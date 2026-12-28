// The WebView runners (build-plan.md 6.7, A5): builds the tools/webview-harness host app, starts
// it on the device with the page from src/page.ts, and takes the results the page posts back.
// iOS runs on the one shared simulator, found by its name and used by UDID; Android runs on the
// emulator adb already sees, or boots the harness's own AVD.

import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "./browser.ts";
import type { TraceJob, TraceResult } from "@wishbox/trace-compare";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const apps = join(root, "tools/webview-harness");
const out = join(root, "target/webview-harness");
const BUNDLE = "dev.wishbox.webview";
const SIMULATOR = "Shared iPhone 17 Pro";
const AVD = "Wishbox_WebView";
const PAGE_TIMEOUT = 1_800_000;

function run(command: string, args: readonly string[], env?: NodeJS.ProcessEnv): string {
    const done = spawnSync(command, args, {
        cwd: root,
        encoding: "utf8",
        timeout: PAGE_TIMEOUT,
        env: { ...process.env, ...env },
    });
    if (done.error !== undefined) {
        throw done.error;
    }
    if (done.status !== 0) {
        throw new Error(`${command} ${args.join(" ")} failed:\n${done.stdout}${done.stderr}`);
    }
    return done.stdout;
}

function newest(dir: string): string {
    const names = readdirSync(dir).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
    const last = names.at(-1);
    if (last === undefined) {
        throw new Error(`${dir} is empty`);
    }
    return join(dir, last);
}

function pause(ms: number): Promise<void> {
    return new Promise((done) => setTimeout(done, ms));
}

// Runs the page for `jobs` once `open` has pointed the app at its URL.
async function traceOnPage(
    jobs: readonly TraceJob[],
    open: (url: string, port: number) => void,
    close: () => void,
): Promise<{ runtime: string; results: TraceResult[] }> {
    const served = await serve(jobs);
    try {
        open(served.url, Number(new URL(served.url).port));
        let timer: NodeJS.Timeout | undefined;
        const timeout = new Promise<never>((_, failed) => {
            timer = setTimeout(() => {
                failed(new Error(`the page didn't answer within ${String(PAGE_TIMEOUT)} ms`));
            }, PAGE_TIMEOUT);
        });
        try {
            return await Promise.race([served.run, timeout]);
        } finally {
            clearTimeout(timer);
        }
    } finally {
        close();
        await served.close();
    }
}

// iOS: the developer directory, the shared simulator's UDID, and the app built for it.

// DEVELOPER_DIR if it's set, else the default Xcode, since the Command Line Tools have no
// simulator.
function developerDir(): string {
    const found = [process.env["DEVELOPER_DIR"], "/Applications/Xcode.app/Contents/Developer"].find(
        (d) => d !== undefined && existsSync(join(d, "Platforms/iPhoneSimulator.platform")),
    );
    if (found === undefined) {
        throw new Error("the iOS runner needs Xcode, and this machine has none");
    }
    return found;
}

function xcrun(args: readonly string[]): string {
    return run("xcrun", args, { DEVELOPER_DIR: developerDir() });
}

interface SimDevice {
    readonly name: string;
    readonly udid: string;
    readonly state: string;
}

function sharedSimulator(): SimDevice {
    const list = JSON.parse(xcrun(["simctl", "list", "devices", "--json"])) as {
        devices: Record<string, SimDevice[]>;
    };
    const found = Object.values(list.devices)
        .flat()
        .find((d) => d.name === SIMULATOR);
    if (found === undefined) {
        throw new Error(`no simulator is named ${SIMULATOR}`);
    }
    return found;
}

let iosApp: string | undefined;

function buildIos(): string {
    if (iosApp !== undefined) {
        return iosApp;
    }
    const app = join(out, "ios/WishboxWebView.app");
    rmSync(app, { recursive: true, force: true });
    mkdirSync(app, { recursive: true });
    const sdk = xcrun(["--sdk", "iphonesimulator", "--show-sdk-path"]).trim();
    const arch = process.arch === "arm64" ? "arm64" : "x86_64";
    xcrun([
        "--sdk",
        "iphonesimulator",
        "swiftc",
        "-O",
        "-sdk",
        sdk,
        "-target",
        `${arch}-apple-ios17.0-simulator`,
        join(apps, "ios/main.swift"),
        "-o",
        join(app, "WishboxWebView"),
    ]);
    copyFileSync(join(apps, "ios/Info.plist"), join(app, "Info.plist"));
    run("codesign", ["--force", "--sign", "-", app]);
    iosApp = app;
    return app;
}

function traceOnIos(
    jobs: readonly TraceJob[],
): Promise<{ runtime: string; results: TraceResult[] }> {
    const app = buildIos();
    const device = sharedSimulator();
    if (device.state !== "Booted") {
        xcrun(["simctl", "boot", device.udid]);
    }
    xcrun(["simctl", "bootstatus", device.udid]);
    xcrun(["simctl", "install", device.udid, app]);
    return traceOnPage(
        jobs,
        (url) => {
            xcrun([
                "simctl",
                "launch",
                "--terminate-running-process",
                device.udid,
                BUNDLE,
                "-url",
                url,
            ]);
        },
        () => {
            spawnSync("xcrun", ["simctl", "terminate", device.udid, BUNDLE], {
                env: { ...process.env, DEVELOPER_DIR: developerDir() },
            });
        },
    );
}

// Android: the SDK, an emulator, and the app built with the SDK's own tools.

function androidSdk(): string {
    const named = process.env["ANDROID_HOME"] ?? process.env["ANDROID_SDK_ROOT"];
    const found = [
        named,
        join(homedir(), "Library/Android/sdk"),
        join(homedir(), "Android/Sdk"),
    ].find((d) => d !== undefined && existsSync(d));
    if (found === undefined) {
        throw new Error("the Android runner needs the Android SDK, and this machine has none");
    }
    return found;
}

function adb(args: readonly string[]): string {
    return run(join(androidSdk(), "platform-tools/adb"), args);
}

function onlineDevice(): boolean {
    return adb(["devices"])
        .split("\n")
        .slice(1)
        .some((line) => /\tdevice$/.test(line));
}

// The system image for this host's architecture, as avdmanager names it.
function systemImage(): string {
    const abi = process.arch === "arm64" ? "arm64-v8a" : "x86_64";
    const images = join(androidSdk(), "system-images");
    for (const level of readdirSync(images).sort().reverse()) {
        for (const tag of readdirSync(join(images, level))) {
            if (existsSync(join(images, level, tag, abi))) {
                return `system-images;${level};${tag};${abi}`;
            }
        }
    }
    throw new Error(`no Android system image for ${abi}`);
}

// Boots the harness's AVD unless an emulator is already online, and says whether it booted one.
async function emulator(): Promise<boolean> {
    if (onlineDevice()) {
        return false;
    }
    const sdk = androidSdk();
    const avds = run(join(sdk, "emulator/emulator"), ["-list-avds"]);
    if (!avds.split("\n").includes(AVD)) {
        const avdmanager = join(newest(join(sdk, "cmdline-tools")), "bin/avdmanager");
        const created = spawnSync(
            avdmanager,
            ["create", "avd", "--name", AVD, "--package", systemImage(), "--device", "pixel_7"],
            { input: "no\n", encoding: "utf8" },
        );
        if (created.status !== 0) {
            throw new Error(`creating the ${AVD} AVD failed:\n${created.stderr}`);
        }
    }
    const child = spawn(
        join(sdk, "emulator/emulator"),
        ["-avd", AVD, "-no-window", "-no-audio", "-no-boot-anim", "-no-snapshot-save"],
        { stdio: "ignore", detached: true },
    );
    child.unref();
    adb(["wait-for-device"]);
    const deadline = Date.now() + 600_000;
    while (adb(["shell", "getprop", "sys.boot_completed"]).trim() !== "1") {
        if (Date.now() > deadline) {
            throw new Error(`the ${AVD} emulator didn't boot within ten minutes`);
        }
        await pause(2_000);
    }
    return true;
}

// Stops the emulator this runner booted, once it has gone from adb's list.
async function stopEmulator(): Promise<void> {
    adb(["emu", "kill"]);
    const deadline = Date.now() + 120_000;
    while (onlineDevice()) {
        if (Date.now() > deadline) {
            throw new Error(`the ${AVD} emulator didn't stop within two minutes`);
        }
        await pause(1_000);
    }
}

let androidApk: string | undefined;

function buildAndroid(): string {
    if (androidApk !== undefined) {
        return androidApk;
    }
    const sdk = androidSdk();
    const tools = newest(join(sdk, "build-tools"));
    const jar = join(newest(join(sdk, "platforms")), "android.jar");
    const dir = join(out, "android");
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(join(dir, "classes"), { recursive: true });
    mkdirSync(join(dir, "dex"), { recursive: true });
    run("javac", [
        "--release",
        "11",
        "-classpath",
        jar,
        "-d",
        join(dir, "classes"),
        join(apps, "android/src/dev/wishbox/webview/MainActivity.java"),
    ]);
    run(join(tools, "d8"), [
        "--release",
        "--lib",
        jar,
        "--min-api",
        "24",
        "--output",
        join(dir, "dex"),
        join(dir, "classes/dev/wishbox/webview/MainActivity.class"),
    ]);
    const unsigned = join(dir, "unsigned.apk");
    run(join(tools, "aapt2"), [
        "link",
        "--manifest",
        join(apps, "android/AndroidManifest.xml"),
        "-I",
        jar,
        "--min-sdk-version",
        "24",
        "--target-sdk-version",
        "36",
        "--version-code",
        "1",
        "--version-name",
        "1.0",
        "-o",
        unsigned,
    ]);
    run("jar", ["uf", unsigned, "-C", join(dir, "dex"), "classes.dex"]);
    const aligned = join(dir, "aligned.apk");
    run(join(tools, "zipalign"), ["-f", "4", unsigned, aligned]);
    const key = join(dir, "debug.keystore");
    run("keytool", [
        "-genkeypair",
        "-keystore",
        key,
        "-storepass",
        "android",
        "-keypass",
        "android",
        "-alias",
        "debug",
        "-keyalg",
        "RSA",
        "-keysize",
        "2048",
        "-validity",
        "365",
        "-dname",
        "CN=Wishbox WebView harness",
    ]);
    const apk = join(dir, "webview-harness.apk");
    run(join(tools, "apksigner"), [
        "sign",
        "--ks",
        key,
        "--ks-pass",
        "pass:android",
        "--out",
        apk,
        aligned,
    ]);
    androidApk = apk;
    return apk;
}

async function traceOnAndroid(
    jobs: readonly TraceJob[],
): Promise<{ runtime: string; results: TraceResult[] }> {
    const apk = buildAndroid();
    const booted = await emulator();
    try {
        // Each build signs with a new debug key, so an earlier install of the harness comes off
        // first.
        spawnSync(join(androidSdk(), "platform-tools/adb"), ["uninstall", BUNDLE]);
        adb(["install", apk]);
        return await traceOnPage(
            jobs,
            (url, port) => {
                adb(["reverse", `tcp:${String(port)}`, `tcp:${String(port)}`]);
                adb(["shell", "am", "start", "-W", "-n", `${BUNDLE}/.MainActivity`, "-d", url]);
            },
            () => {
                spawnSync(join(androidSdk(), "platform-tools/adb"), [
                    "shell",
                    "am",
                    "force-stop",
                    BUNDLE,
                ]);
                spawnSync(join(androidSdk(), "platform-tools/adb"), ["reverse", "--remove-all"]);
            },
        );
    } finally {
        if (booted) {
            await stopEmulator();
        }
    }
}

export function traceInWebView(
    target: "ios-wkwebview" | "android-webview",
    jobs: readonly TraceJob[],
): Promise<{ runtime: string; results: TraceResult[] }> {
    return target === "ios-wkwebview" ? traceOnIos(jobs) : traceOnAndroid(jobs);
}
