import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import webpack from "webpack";
import CablesWebpackHelper from "./webpack.helper.js";
import BuildUtil from "../build_util.js";

/**
 *
 * @param {import("./webpack.config").CablesWebpackConfig} config
 * @param {Object} patchJson
 * @param {{"log": Function, "error": Function, "warn": Function, "info": Function, "debug": Function}} [logger]
 */
export default (config, patchJson, logger = console) =>
{
    if (!logger) logger = console;
    logger.info("assembling ograf");

    const patchFile = config.entry;
    const targetDir = config.output.path;
    const buildMode = config.mode || "production";
    const __dirname = path.dirname(fileURLToPath(import.meta.url));

    const properties = {};
    const customActions = [];
    const actionDurations = [];
    let stepCount = null;
    const ops = patchJson.ops || [];
    for (let i = 0; i < ops.length; i++)
    {
        const part = ops[i].storage && ops[i].storage.ograf;
        if (!part) continue;

        if (part.properties) Object.assign(properties, part.properties);
        if (part.stepCount !== undefined)
        {
            if (stepCount === null) stepCount = part.stepCount;
            else stepCount = Math.max(stepCount, part.stepCount);
        }

        const actions = part.customActions || [];
        for (let j = 0; j < actions.length; j++)
        {
            if (!customActions.some((existing) => { return existing.id === actions[j].id; })) customActions.push(actions[j]);
        }

        const durations = part.actionDurations || [];
        for (let j = 0; j < durations.length; j++)
        {
            const existing = actionDurations.find((entry) => { return entry.type === durations[j].type && entry.customActionId === durations[j].customActionId; });
            if (existing) Object.assign(existing, durations[j]);
            else actionDurations.push({ ...durations[j] });
        }
    }
    for (let i = 0; i < actionDurations.length; i++)
    {
        if (actionDurations[i].duration === undefined) actionDurations[i].duration = -1;
    }

    const orderedNames = Object.keys(properties).filter((key) => { return properties[key].order !== undefined; });
    const unorderedNames = Object.keys(properties).filter((key) => { return properties[key].order === undefined; });
    orderedNames.sort((a, b) => { return properties[a].order - properties[b].order; });
    const propertyNames = orderedNames.concat(unorderedNames);
    const sortedProperties = {};
    for (let i = 0; i < propertyNames.length; i++)
    {
        const propertyName = propertyNames[i];
        sortedProperties[propertyName] = properties[propertyName];
    }

    const name = String(patchJson.name || "patch").replace(/[/\\?<>:*|"\x00-\x1f]/g, "").replace(/ /g, "_");
    const manifest = {
        "$schema": "https://ograf.ebu.io/v1/specification/json-schemas/graphics/schema.json",
        "id": "cables-" + (patchJson.shortId || name),
        "version": "0.0." + (patchJson.exports || 0),
        "name": patchJson.name || "cables patch",
        "description": "made with cables",
        "main": "cables.ograf.js",
        "schema": { "type": "object", "properties": sortedProperties },
        "customActions": customActions,
        "supportsRealTime": true,
        "supportsNonRealTime": true
    };
    if (stepCount !== null) manifest.stepCount = stepCount;
    if (actionDurations.length > 0) manifest.actionDurations = actionDurations;
    const screenshotFile = path.join(path.dirname(patchFile), "screenshot.png");
    if (fs.existsSync(screenshotFile))
    {
        const thumbnail = { "file": "screenshot.png" };
        const header = fs.readFileSync(screenshotFile).subarray(0, 24);
        if (header.toString("ascii", 12, 16) === "IHDR") thumbnail.resolution = { "width": header.readUInt32BE(16), "height": header.readUInt32BE(20) };
        manifest.thumbnails = [thumbnail];
    }

    const jsPath = CablesWebpackHelper.getJsPath(config);
    const libraries = [];
    const deps = CablesWebpackHelper.getOpDependencies();
    for (let i = 0; i < deps.length; i++)
    {
        const dep = deps[i];
        const isRemote = /^https?:\/\//i.test(dep.src);
        if (!dep.type || dep.type === "op" || (dep.type === "commonjs" && !isRemote)) continue;
        const library = { "src": isRemote ? dep.src : jsPath + dep.src, "type": dep.type };
        if (dep.export) library.export = dep.export;
        libraries.push(library);
    }

    const manifestFileName = name + ".ograf.json";
    const template = path.join(__dirname, "..", "..", BuildUtil.OGRAF_TEMPLATE);

    const graphicCode = fs.readFileSync(template, "utf8")
        .replace("\"__CABLES_PATCH_ID__\"", JSON.stringify(patchJson.shortId || ""))
        .replace("\"__CABLES_PATCH_JS__\"", JSON.stringify(jsPath + "patch.js"))
        .replace("\"__CABLES_ASSET_PATH__\"", JSON.stringify(CablesWebpackHelper.getAssetPath(config)))
        .replace("\"__CABLES_LIBRARIES__\"", JSON.stringify(libraries));

    const files = {};
    files[manifestFileName] = JSON.stringify(manifest, null, 4);
    files[manifest.main] = graphicCode;

    let plugins = [
        CablesWebpackHelper.removeEmptyChunk(),
        {
            "apply": function (compiler)
            {
                compiler.hooks.thisCompilation.tap("CablesWebpackOgraf", (compilation) =>
                {
                    compilation.hooks.processAssets.tap({
                        "name": "CablesWebpackOgraf",
                        "stage": webpack.Compilation.PROCESS_ASSETS_STAGE_ADDITIONAL
                    }, () =>
                    {
                        Object.keys(files).forEach((fileName) =>
                        {
                            compilation.emitAsset(fileName, new webpack.sources.RawSource(files[fileName]));
                        });
                    });
                });
            }
        }
    ];

    if (config.plugins?.ograf) plugins = plugins.concat(config.plugins.ograf);
    if (config.plugins?.all) plugins = plugins.concat(config.plugins.all);

    let buildConfig = {
        "name": "ograf",
        "mode": buildMode,
        "entry": patchFile,
        "output": {
            "path": targetDir
        },
        "module": {
            "rules": [
                {
                    "test": /\.cables/,
                    "type": "json"
                }
            ]
        },
        "plugins": plugins,
        "optimization": { "minimize": false },
        "dependencies": ["assets", "files", "combine"]
    };
    if (config.overrides?.ograf) buildConfig = CablesWebpackHelper.mergeConfig(buildConfig, config.overrides.ograf);
    if (config.overrides?.all) buildConfig = CablesWebpackHelper.mergeConfig(buildConfig, config.overrides.all);

    return buildConfig;
};

