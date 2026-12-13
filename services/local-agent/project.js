
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

function inspectViteProject(root) {
    const packagePath = path.join(root, "package.json");

    if (!fs.existsSync(packagePath)) {
        return null;
    }

    let packageJson;

    try {
        packageJson = JSON.parse(
            fs.readFileSync(packagePath, "utf8")
        );
    } catch {
        return null;
    }

    const dependencies = {
        ...packageJson.dependencies,
        ...packageJson.devDependencies
    };

    if (!dependencies.vite) {
        return null;
    }

    if (
        !packageJson.scripts ||
        typeof packageJson.scripts.build !== "string"
    ) {
        return null;
    }

    return {
        root,
        outputDirectory: path.join(root, "dist")
    };
}

function findViteProjects(selectedFolder) {
    const root = path.resolve(selectedFolder);
    const projects = [];

    const rootProject = inspectViteProject(root);

    if (rootProject) {
        return [rootProject];
    }

    let entries;

    try {
        entries = fs.readdirSync(root, {
            withFileTypes: true
        });
    } catch {
        throw new Error("Unable to read the selected folder.");
    }

    for (const entry of entries) {
        if (
            !entry.isDirectory() ||
            entry.name === "node_modules" ||
            entry.name.startsWith(".")
        ) {
            continue;
        }

        const subfolder = path.join(root, entry.name);
        const project = inspectViteProject(subfolder);

        if (project) {
            projects.push(project);
        }
    }

    return projects;
}

function validateViteProject(projectFolder) {
    if (
        typeof projectFolder !== "string" ||
        !projectFolder.trim()
    ) {
        throw new Error("Please select a project folder.");
    }

    const root = path.resolve(projectFolder);

    if (
        !fs.existsSync(root) ||
        !fs.statSync(root).isDirectory()
    ) {
        throw new Error("Selected project folder does not exist.");
    }

    const projects = findViteProjects(root);

    if (projects.length === 0) {
        throw new Error(
            "No valid Vite project found. Select a folder containing a package.json with Vite and a build script."
        );
    }

    if (projects.length > 1) {
        throw new Error(
            "Multiple Vite projects found. Please select the specific project folder:\n\n" +
            projects.map(project => project.root).join("\n")
        );
    }

    return projects[0];
}

function runBuild(projectRoot) {
    return new Promise((resolve, reject) => {
        const isWindows = process.platform === "win32";

        const command = isWindows ? "cmd.exe" : "npm";

        const args = isWindows
            ? ["/d", "/s", "/c", "npm run build"]
            : ["run", "build"];

        const child = spawn(command, args, {
            cwd: projectRoot,
            windowsHide: true,
            stdio: ["ignore", "pipe", "pipe"]
        });

        let output = "";
        let settled = false;

        const timeout = setTimeout(() => {
            child.kill();
            finish(
                new Error("Production build timed out after 5 minutes.")
            );
        }, 5 * 60 * 1000);

        function collect(data) {
            output += data.toString();

            if (output.length > 100000) {
                output = output.slice(-100000);
            }
        }

        function finish(error, result) {
            if (settled) return;

            settled = true;
            clearTimeout(timeout);

            if (error) reject(error);
            else resolve(result);
        }

        child.stdout.on("data", collect);
        child.stderr.on("data", collect);

        child.once("error", error => {
            finish(
                new Error(`Unable to start npm: ${error.message}`)
            );
        });

        child.once("close", code => {
            if (code !== 0) {
                finish(
                    new Error(
                        `Vite production build failed.\n\n${output.slice(-12000)}`
                    )
                );
                return;
            }

            finish(null, output);
        });
    });
}

async function buildViteProject(projectFolder) {
    const project = validateViteProject(projectFolder);

    console.log(
        "[easeDemo] Building Vite project:",
        project.root
    );

    await runBuild(project.root);

    const indexPath = path.join(
        project.outputDirectory,
        "index.html"
    );

    if (!fs.existsSync(indexPath)) {
        throw new Error(
            "Build completed, but the dist/index.html file was not found."
        );
    }

    console.log("[easeDemo] Production build completed.");

    return project;
}

module.exports = {
    validateViteProject,
    findViteProjects,
    buildViteProject
};
