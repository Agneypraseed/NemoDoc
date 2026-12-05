import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));

export function protectedPaths(paths) {
  return paths.filter((path) => {
    const parts = path.toLowerCase().split("/");
    const filename = parts.at(-1);
    return (
      parts[0] === "data" ||
      parts[0] === "output" ||
      (filename.startsWith(".env.") && filename !== ".env.example") ||
      filename === ".env"
    );
  });
}

export function checkRepository(directory) {
  const gitPaths = (...args) =>
    execFileSync("git", ["ls-files", "-z", "--cached", ...args], {
      cwd: directory,
      encoding: "utf8",
    })
      .split("\0")
      .filter(Boolean);

  const ignored = gitPaths("--ignored", "--exclude-per-directory=.gitignore");
  return [...new Set([...protectedPaths(gitPaths()), ...ignored])].sort();
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const paths = checkRepository(root);
  if (paths.length) {
    for (const path of paths)
      console.error(
        `Protected or ignored path in the Git index: ${JSON.stringify(path)}`,
      );
    process.exitCode = 1;
  } else console.log("Repository paths passed.");
}
