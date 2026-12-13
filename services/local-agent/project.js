
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const BUILD_TIMEOUT_MS = 5 * 60 * 1000;
const MAX_BUILD_OUTPUT = 100000;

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

    return { root };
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




async function runBuild(projectRoot, outputDirectory) {
    let output = "";
    const deadline = Date.now() + BUILD_TIMEOUT_MS;

    function collect(data) {
        output += data.toString();

        if (output.length > MAX_BUILD_OUTPUT) {
            output = output.slice(-MAX_BUILD_OUTPUT);
        }
    }

    function resolveBin(packageName, binName) {
        let entry;

        try {
            entry = require.resolve(packageName, {
                paths: [projectRoot]
            });
        } catch {
            throw new Error(
                `Required project dependency not found: ${packageName}`
            );
        }

        let directory = path.dirname(entry);

        while (directory !== path.dirname(directory)) {
            const packagePath = path.join(
                directory,
                "package.json"
            );

            if (fs.existsSync(packagePath)) {
                const pkg = JSON.parse(
                    fs.readFileSync(packagePath, "utf8")
                );

                if (pkg.name === packageName) {
                    const bin = pkg.bin;

                    const relativeBin =
                        typeof bin === "string"
                            ? bin
                            : bin?.[binName];

                    if (!relativeBin) {
                        throw new Error(
                            `Executable "${binName}" not found in ${packageName}.`
                        );
                    }

                    return path.join(directory, relativeBin);
                }
            }

            directory = path.dirname(directory);
        }

        throw new Error(
            `Unable to locate ${packageName} executable.`
        );
    }

    function terminateChild(child) {
        return new Promise(resolveTermination => {
            if (
                child.exitCode !== null ||
                child.signalCode !== null
            ) {
                resolveTermination();
                return;
            }

            if (process.platform === "win32") {
                const killer = spawn(
                    "taskkill",
                    ["/PID", String(child.pid), "/T", "/F"],
                    {
                        windowsHide: true,
                        stdio: "ignore"
                    }
                );

                let completed = false;

                function finishTermination() {
                    if (completed) return;
                    completed = true;

                    if (
                        child.exitCode === null &&
                        child.signalCode === null
                    ) {
                        try {
                            child.kill();
                        } catch {
                            // The process may already have exited.
                        }
                    }

                    resolveTermination();
                }

                killer.once("error", finishTermination);
                killer.once("close", finishTermination);
                return;
            }

            try {
                process.kill(-child.pid, "SIGTERM");
            } catch {
                try {
                    child.kill("SIGTERM");
                } catch {
                    // The process may already have exited.
                }
            }

            const forceKill = setTimeout(() => {
                try {
                    process.kill(-child.pid, "SIGKILL");
                } catch {
                    try {
                        child.kill("SIGKILL");
                    } catch {
                        // The process may already have exited.
                    }
                }
            }, 3000);

            forceKill.unref();

            child.once("close", () => {
                clearTimeout(forceKill);
                resolveTermination();
            });
        });
    }

    function runCommand(script, args) {
        return new Promise((resolveCommand, rejectCommand) => {
            const remainingTime = deadline - Date.now();

            if (remainingTime <= 0) {
                rejectCommand(
                    new Error(
                        "Production build timed out after 5 minutes."
                    )
                );
                return;
            }

            const child = spawn(
                process.execPath,
                [script, ...args],
                {
                    cwd: projectRoot,
                    windowsHide: true,
                    detached: process.platform !== "win32",
                    stdio: ["ignore", "pipe", "pipe"]
                }
            );

            let settled = false;
            let timedOut = false;

            const timeout = setTimeout(() => {
                timedOut = true;
                terminateChild(child).catch(() => {
                    try {
                        child.kill();
                    } catch {
                        // The process may already have exited.
                    }
                });
            }, remainingTime);

            function finish(error) {
                if (settled) return;

                settled = true;
                clearTimeout(timeout);

                if (error) rejectCommand(error);
                else resolveCommand();
            }

            child.stdout.on("data", collect);
            child.stderr.on("data", collect);

            child.once("error", error => {
                finish(error);
            });

            child.once("close", code => {
                if (timedOut) {
                    finish(
                        new Error(
                            "Production build timed out after 5 minutes."
                        )
                    );
                } else if (code === 0) {
                    finish();
                } else {
                    finish(
                        new Error(
                            `Build command failed with exit code ${code}.`
                        )
                    );
                }
            });
        });
    }

    try {
        const packageJson = JSON.parse(
            fs.readFileSync(
                path.join(projectRoot, "package.json"),
                "utf8"
            )
        );

        const buildScript = packageJson.scripts?.build || "";

        const isStandardBuild =
            /^\s*(?:tsc\s+-b\s*&&\s*)?vite\s+build\s*$/.test(
                buildScript
            );

        if (!isStandardBuild) {
            throw new Error(
                "Unsupported Vite build script. easeDemo currently supports 'vite build' and 'tsc -b && vite build'."
            );
        }

        if (buildScript.includes("tsc -b")) {
            console.log("[easeDemo] Running TypeScript compilation...");

            const tsc = resolveBin("typescript", "tsc");

            await runCommand(tsc, ["-b"]);
        }

        console.log("[easeDemo] Running Vite production build...");

        const vite = resolveBin("vite", "vite");

        await runCommand(vite, [
            "build",
            "--outDir",
            outputDirectory,
            "--emptyOutDir"
        ]);

        console.log("[easeDemo] Production build completed.");

        return output;
    } catch (error) {
        throw new Error(
            `${error.message}\n\n${output.slice(-12000)}`
        );
    }
}



async function buildViteProject(projectFolder) {
    const project = validateViteProject(projectFolder);

    const outputDirectory = fs.mkdtempSync(
        path.join(os.tmpdir(), "easedemo-vite-")
    );

    const cleanup = async () => {
        await fs.promises.rm(outputDirectory, {
            recursive: true,
            force: true,
            maxRetries: 3,
            retryDelay: 200
        });
    };

    console.log(
        "[easeDemo] Building Vite project:",
        project.root
    );

    console.log(
        "[easeDemo] Temporary output directory:",
        outputDirectory
    );

    try {
        await runBuild(project.root, outputDirectory);

        const indexPath = path.join(
            outputDirectory,
            "index.html"
        );

        if (
            !fs.existsSync(indexPath) ||
            !fs.statSync(indexPath).isFile()
        ) {
            throw new Error(
                "Build completed, but the temporary output directory does not contain index.html."
            );
        }

        console.log(
            "[easeDemo] Production build completed."
        );

        return {
            ...project,
            outputDirectory,
            cleanup
        };
    } catch (error) {
        try {
            await cleanup();
        } catch (cleanupError) {
            console.error(
                "[easeDemo] Temporary build cleanup failed:",
                cleanupError.message
            );
        }

        throw error;
    }
}

module.exports = {
    validateViteProject,
    findViteProjects,
    buildViteProject
};
