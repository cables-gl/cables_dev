import path from "path";
import { fileURLToPath } from "url";
import { cablesBuildConfig } from "./builder/src/webpack/webpack.config.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default (/** @type Object<String,String> */ env = {}) =>
{

    /** @type Object<String,String|Boolean|String[]> */
    const options = {
        "type": "html", // html, patch, headless or ograf
        "minify": true,
        "minifyglsl": true,
        "sourcemaps": false,
        "combinejs": true,
        "flat": false,
        "assets": "auto",
        "clean": true,
        "loglevel": "info",
        "opsDirs": []
    };
    Object.keys(env).forEach((key) =>
    {
        if (env[key] === "true") options[key] = true;
        else if (env[key] === "false") options[key] = false;
        else options[key] = env[key];
    });

    return cablesBuildConfig({
        "entry": path.join(__dirname, ".."),
        "output": { "path": options.output ? path.resolve(options.output) : path.join(__dirname, "export", options.type) },
        "options": options
    });
};
