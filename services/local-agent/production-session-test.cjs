const dns = require("node:dns").promises;
const { startViteProjectSession } = require("./session");

const PROJECT = "C:/Users/battu/OneDrive/Desktop/easeDemo/apps/demo-app";
const PASSWORD = process.env.EASEDEMO_TEST_PASSWORD;

async function main() {
    if (!PASSWORD || PASSWORD.length < 8) {
        throw new Error("Set EASEDEMO_TEST_PASSWORD before running this test.");
    }

    let session;

    try {
        console.log("\n=== STARTING PRODUCTION SESSION ===");

        session = await startViteProjectSession(PROJECT, PASSWORD);

        const baseUrl = session.url;
        const hostname = new URL(baseUrl).hostname;

console.log("\n=== WAITING FOR PUBLIC DNS ===");

let dnsResolved = false;

for (let attempt = 1; attempt <= 18; attempt++) {
    try {
        const result = await dns.lookup(hostname);
        console.log(`DNS resolved on attempt ${attempt}:`, result.address);
        dnsResolved = true;
        break;
    } catch (error) {
        console.log(`DNS attempt ${attempt}/18: ${error.code}`);
        await new Promise(resolve => setTimeout(resolve, 5000));
    }
}

if (!dnsResolved) {
    throw new Error("Cloudflare hostname did not resolve after 90 seconds.");
}
        console.log("\nPublic URL:", baseUrl);

        console.log("\n=== TEST 1: UNAUTHENTICATED ACCESS ===");

        const lockedResponse = await fetch(baseUrl, {
            redirect: "manual"
        });

        const lockedHtml = await lockedResponse.text();

        console.log("Status:", lockedResponse.status);
        console.log("Login page:", lockedHtml.includes("This project is locked."));
        console.log("No application access:", lockedResponse.status === 401);

        if (lockedResponse.status !== 401) {
            throw new Error("Unauthenticated access was not blocked.");
        }

        console.log("\n=== TEST 2: PASSWORD AUTHENTICATION ===");

        const loginResponse = await fetch(
            new URL("/__easedemo/login", baseUrl),
            {
                method: "POST",
                redirect: "manual",
                headers: {
                    "Content-Type": "application/x-www-form-urlencoded",
                    "Origin": baseUrl,
                    "Sec-Fetch-Site": "same-origin"
                },
                body: new URLSearchParams({
                    password: PASSWORD
                }).toString()
            }
        );

        const loginHtml = await loginResponse.text();

        console.log("Login status:", loginResponse.status);
        console.log("Success page:", loginHtml.includes("Access granted!"));

        const setCookie = loginResponse.headers.get("set-cookie") || "";
        const cookieMatch = setCookie.match(
            /__Host-easedemo_session=([a-f0-9]{64})/i
        );

        if (loginResponse.status !== 200 || !cookieMatch) {
            throw new Error("Authentication failed or session cookie was not issued.");
        }

        const cookie = `__Host-easedemo_session=${cookieMatch[1]}`;

        console.log("Secure session cookie issued:", true);

        console.log("\n=== TEST 3: AUTHENTICATED APPLICATION ===");

        const appResponse = await fetch(baseUrl, {
            headers: {
                Cookie: cookie
            },
            redirect: "manual"
        });

        const appHtml = await appResponse.text();

        console.log("Application status:", appResponse.status);
        console.log("Production HTML received:", appHtml.includes("<html"));

        if (appResponse.status !== 200) {
            throw new Error("Authenticated application access failed.");
        }

        if (
            appHtml.includes("/@vite/client") ||
            appHtml.includes("@react-refresh") ||
            appHtml.includes("/src/main.tsx")
        ) {
            throw new Error("Vite development assets detected in production HTML.");
        }

        console.log("Vite development client absent:", true);

        console.log("\n=== TEST 4: PRODUCTION ASSETS ===");

        const scriptMatch = appHtml.match(
            /<script[^>]+src=["']([^"']+)["']/
        );

        if (!scriptMatch) {
            throw new Error("Production JavaScript bundle not found.");
        }

        const scriptUrl = new URL(scriptMatch[1], baseUrl);

        const jsResponse = await fetch(scriptUrl, {
            headers: { Cookie: cookie }
        });

        const js = await jsResponse.text();

        console.log("JavaScript status:", jsResponse.status);
        console.log("JavaScript size:", js.length, "characters");
        console.log("Production bundle received:", jsResponse.status === 200);

        if (jsResponse.status !== 200 || js.length === 0) {
            throw new Error("Production JavaScript asset failed to load.");
        }

        if (
            js.includes("/@vite/client") ||
            js.includes("@react-refresh")
        ) {
            throw new Error("Vite development runtime detected in JavaScript.");
        }

        const cssMatch = appHtml.match(
            /<link[^>]+href=["']([^"']+\.css)["']/
        );

        if (cssMatch) {
            const cssResponse = await fetch(
                new URL(cssMatch[1], baseUrl),
                { headers: { Cookie: cookie } }
            );

            console.log("CSS status:", cssResponse.status);

            if (cssResponse.status !== 200) {
                throw new Error("Production CSS asset failed to load.");
            }

            await cssResponse.arrayBuffer();
        }

        console.log("\nALL PRODUCTION SESSION TESTS PASSED.");

    } finally {
        if (session) {
            console.log("\n=== STOPPING SESSION ===");
            await session.stop();
        }
    }
}

main().catch(error => {
    console.error("\nTEST FAILED:", error);
    process.exitCode = 1;
});
