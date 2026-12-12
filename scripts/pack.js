// Packages the Chrome Web Store upload ZIP (only runtime files: manifest.json, icons/, src/).
// Usage: node scripts/pack.js
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
const distDir = path.join(root, "dist");
const stageDir = path.join(distDir, "_stage");
const outZip = path.join(distDir, `twostrangers-country-skipper-v${manifest.version}.zip`);

fs.rmSync(stageDir, { recursive: true, force: true });
fs.mkdirSync(stageDir, { recursive: true });

for (const entry of ["manifest.json", "icons", "src"]) {
  fs.cpSync(path.join(root, entry), path.join(stageDir, entry), { recursive: true });
}

if (fs.existsSync(outZip)) fs.rmSync(outZip, { force: true });

if (process.platform === "win32") {
  // Build standard forward-slash (POSIX) ZIP entries required by Chrome Web Store.
  const ps = [
    "Add-Type -AssemblyName System.IO.Compression",
    "Add-Type -AssemblyName System.IO.Compression.FileSystem",
    `$stage = (Resolve-Path '${stageDir}').Path`,
    `$zip = [System.IO.Compression.ZipFile]::Open('${outZip}', 'Create')`,
    "try {",
    "  Get-ChildItem -Path $stage -Recurse -File | ForEach-Object {",
    "    $rel = $_.FullName.Substring($stage.Length + 1).Replace('\\', '/')",
    "    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $rel, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null",
    "  }",
    "} finally { $zip.Dispose() }",
  ].join("; ");
  execFileSync("powershell", ["-NoProfile", "-Command", ps], { stdio: "inherit" });
} else {
  execFileSync("zip", ["-r", outZip, "."], { cwd: stageDir, stdio: "inherit" });
}

fs.rmSync(stageDir, { recursive: true, force: true });
console.log("Created:", outZip, `(${fs.statSync(outZip).size} bytes)`);
