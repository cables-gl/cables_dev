import path from "path";
import { fileURLToPath } from "url";
import { cablesBuildConfig } from "./builder/src/webpack/webpack.config.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default (env = {}) =>
{
    const options = {
        "type": "html", // html, patch or headless
        "minify": true,
        "minifyglsl": true,
        "sourcemaps": false,
        "combinejs": true,
        "flat": false,
        "assets": "auto",
        "clean": true,
        "loglevel": "info",
        ...env
    };

    return cablesBuildConfig({
        "entry": path.join(__dirname, ".."),
        "output": { "path": path.join(__dirname, "export", options.type) },
        "options": options
    });
};
