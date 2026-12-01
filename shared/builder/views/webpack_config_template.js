import path from "path";
import { fileURLToPath } from "url";
import { cablesBuildConfig } from "./builder/src/webpack/webpack.config.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default (env = {}) =>
{
    return cablesBuildConfig({
        "entry": path.join(__dirname, ".."),
        "output": {
            "path": path.join(__dirname, "dist")
        },
        "options": env
    });
};
