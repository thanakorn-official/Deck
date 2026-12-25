// Builds android/ into src-tauri/app/deck.apk, which Deck carries and installs over USB:
//   node scripts/android.mjs
// Only needed after a change in android/. It uses the Android SDK and the Java of Android Studio, and signs
// with a key outside the repository: a phone takes an update only if it is signed with the same key.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const from = join(root, "android");
const sdk = process.env.ANDROID_HOME ?? join(process.env.LOCALAPPDATA ?? "", "Android/Sdk");
const tools = join(sdk, "build-tools/37.0.0");
const platform = join(sdk, "platforms/android-36/android.jar");
const java = join(process.env.JAVA_HOME ?? "C:/Program Files/Android/Android Studio/jbr", "bin");
const key = process.env.DECK_KEYSTORE ?? join(homedir(), ".noah/deck-android.keystore");
/** Guards nothing by itself: the file must stay on this computer. */
const PASSWORD = "noah-deck";

function run(program, args) {
  const done = spawnSync(program, args, { encoding: "utf8" });
  if (done.status !== 0) throw new Error(`${program}\n${done.error ?? ""}${done.stdout}${done.stderr}`);
}
const files = (folder) => readdirSync(folder, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name)).sort();

// A phone gets the app again when this differs.
const hash = createHash("sha256");
for (const file of files(from)) hash.update(relative(from, file).replaceAll("\\", "/")).update(readFileSync(file));
const version = hash.digest("hex").slice(0, 12);

const work = mkdtempSync(join(tmpdir(), "deck-apk-"));
try {
  const at = (name) => join(work, name);
  run(join(tools, "aapt2.exe"), ["compile", "--dir", join(from, "res"), "-o", at("res.zip")]);
  run(join(tools, "aapt2.exe"), ["link", "-o", at("raw.apk"), "--manifest", join(from, "AndroidManifest.xml"), "-I", platform, "--java", at("gen"),
    "--min-sdk-version", "24", "--target-sdk-version", "36", "--version-code", "1", "--version-name", version, at("res.zip")]);
  mkdirSync(at("classes"));
  const sources = [...files(join(from, "java")), ...files(at("gen"))];
  run(join(java, "javac.exe"), ["-encoding", "UTF-8", "-source", "11", "-target", "11", "-Xlint:-options", "-classpath", platform, "-d", at("classes"), ...sources]);
  run(join(java, "java.exe"), ["-cp", join(tools, "lib/d8.jar"), "com.android.tools.r8.D8", "--release", "--min-api", "24", "--lib", platform, "--output", work, ...files(at("classes"))]);
  run(join(java, "jar.exe"), ["ufM", at("raw.apk"), "-C", work, "classes.dex"]);
  run(join(tools, "zipalign.exe"), ["4", at("raw.apk"), at("deck.apk")]);
  if (!existsSync(key)) {
    run(join(java, "keytool.exe"), ["-genkeypair", "-alias", "deck", "-dname", "CN=NOAH Deck", "-keyalg", "RSA", "-keysize", "2048", "-validity", "20000",
      "-storepass", PASSWORD, "-keypass", PASSWORD, "-keystore", key]);
    console.log(`Made a new key: ${key}. Keep a copy of it.`);
  }
  const signer = ["--enable-native-access=ALL-UNNAMED", "-jar", join(tools, "lib/apksigner.jar")];
  run(join(java, "java.exe"), [...signer, "sign", "--ks", key, "--ks-pass", `pass:${PASSWORD}`, "--v4-signing-enabled", "false", at("deck.apk")]);
  run(join(java, "java.exe"), [...signer, "verify", at("deck.apk")]);
  mkdirSync(join(root, "src-tauri/app"), { recursive: true });
  cpSync(at("deck.apk"), join(root, "src-tauri/app/deck.apk"));
  writeFileSync(join(root, "src-tauri/app/version"), version);
  console.log(`src-tauri/app/deck.apk ${version}, ${readFileSync(at("deck.apk")).length} bytes`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
