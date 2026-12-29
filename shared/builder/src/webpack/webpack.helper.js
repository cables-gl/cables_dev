import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import deepmerge from "deepmerge";
import TerserPlugin from "terser-webpack-plugin";
import sanitizeFileName from "sanitize-filename";
import BuildUtil from "../build_util.js";

export default class CablesWebpackHelper
{

    constructor()
    {
        this._log = console;
        this._buildUtil = new BuildUtil(this._log);
        this._opLookUp = {
            "names": [],
            "ids": []
        };
        this._opDependencies = [];
        this._coreLibs = [];
        this._copiedJsFiles = [];
        this._assets = { "replacements": {}, "files": [], "warnings": [] };
        this._opIdReplacements = {};
        this._ops = [];
    }

    /**
     * @param {String} dir
     * @param {String} file
     * @returns {Boolean}
     */
    isPathInside(dir, file)
    {
        const relative = path.relative(path.resolve(dir), path.resolve(file));
        return relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative);
    }

    /**
     * @param {String} dir
     * @param {String} fileName
     * @returns {String}
     */
    getFileInside(dir, fileName)
    {
        const file = path.resolve(dir, fileName);
        if (!this.isPathInside(dir, file)) throw new Error("file outside of its folder: " + fileName);
        return file;
    }

    /**
     * @param {import("./webpack.config").CablesWebpackConfig} config
     * @returns {String}
     */
    getAssetSourceDir(config)
    {
        if (config.options?.assetDir) return path.resolve(config.options.assetDir);
        return path.join(path.resolve(path.dirname(config.entry)), "assets");
    }

    /**
     * @param {import("./webpack.config").CablesWebpackConfig} config
     * @returns {String}
     */
    getAssetLibraryDir(config)
    {
        if (config.options?.assetLibraryDir) return path.resolve(config.options.assetLibraryDir);
        return path.join(this.getAssetSourceDir(config), "library");
    }

    /**
     * @param {import("./webpack.config").CablesWebpackConfig} config
     * @param {String} file
     * @returns {Boolean}
     */
    isAllowedAsset(config, file)
    {
        const allowedDirs = config.options?.allowedAssetDirs;
        return !allowedDirs || allowedDirs.some((dir) => { return this.isPathInside(dir, file); });
    }

    /**
     * @param {import("./webpack.config").CablesWebpackConfig} config
     * @param {String} lib
     * @returns {{name: String, file: String}} name is relative to the js folder of the export
     */
    getLibFile(config, lib)
    {
        const libsDir = config.options?.libsDir ? path.resolve(config.options.libsDir) : path.join(this.getDevDir(config), "shared", "libs");
        if (!lib.startsWith("/assets/") || !lib.endsWith(".js")) return { "name": lib, "file": this.getFileInside(libsDir, lib) };

        const name = lib.substring(1);
        // buildable exports have uploaded libs in their libs folder
        const buildableFile = this.getFileInside(libsDir, name);
        if (fs.existsSync(buildableFile)) return { "name": name, "file": buildableFile };

        let assetDir = this.getAssetSourceDir(config);
        let assetName = lib.substring("/assets/".length);
        if (assetName.startsWith("library/"))
        {
            assetDir = this.getAssetLibraryDir(config);
            assetName = assetName.substring("library/".length);
        }
        const file = this.getFileInside(assetDir, assetName);
        if (!this.isAllowedAsset(config, file)) throw new Error("file outside of its folder: " + lib);
        return { "name": name, "file": file };
    }

    /**
     * cables_dev checkout for shared/libs and shared/client, options.devDir or the repo this package is in
     *
     * @param {import("./webpack.config").CablesWebpackConfig} config
     * @returns {String}
     */
    getDevDir(config)
    {
        if (config.options?.devDir) return config.options.devDir;
        const repoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
        if (fs.existsSync(path.join(repoDir, "shared", "libs"))) return repoDir;
        throw new Error("could not find cables_dev, set options.devDir");
    }

    /**
     * cables checkout to build core and corelibs from, options.coreDir or cables/ in the repo this package is in
     *
     * @param {import("./webpack.config").CablesWebpackConfig} config
     * @returns {String}
     */
    getCoreDir(config)
    {
        if (config.options?.coreDir) return config.options.coreDir;
        const repoCoreDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "cables");
        if (fs.existsSync(path.join(repoCoreDir, "src", "core"))) return repoCoreDir;
        throw new Error("could not find cables, set options.coreDir");
    }

    /**
     * finds the ops used in the patch and in its subpatch ops, in the ops folder of the export first, then in options.opsDirs,
     * the first dir that contains an op wins
     *
     * @param {import("./webpack.config").CablesWebpackConfig} config
     * @param {Object} patchJson
     */
    collectOps(config, patchJson)
    {
        this._opLookUp = { "names": [], "ids": [] };
        this._opDependencies = [];
        this._coreLibs = [];
        this._copiedJsFiles = [];

        const opsDirs = [path.join(path.resolve(path.dirname(config.entry)), "ops")];
        (config.options?.opsDirs || []).forEach((dir) => { opsDirs.push(path.resolve(dir)); });

        /** @type {Object<String, String>} */
        const opDirsByName = {};
        const givenOpDirs = config.options?.opDirs || {};
        Object.keys(givenOpDirs).forEach((opName) => { opDirsByName[opName] = path.resolve(givenOpDirs[opName]); });
        const isOpDir = (dir, opName) =>
        {
            return fs.existsSync(path.join(dir, opName + ".json")) && fs.existsSync(path.join(dir, opName + ".js"));
        };
        const findOpDirs = (dir) =>
        {
            let entries = [];
            try
            {
                entries = fs.readdirSync(dir, { "withFileTypes": true });
            }
            catch (e)
            {
                return;
            }
            const dirName = path.basename(dir);
            const opDirFound = dirName.startsWith("Ops.")
                && entries.some((entry) => { return entry.isFile() && entry.name === dirName + ".json"; })
                && entries.some((entry) => { return entry.isFile() && entry.name === dirName + ".js"; });
            if (opDirFound)
            {
                if (!opDirsByName.hasOwnProperty(dirName)) opDirsByName[dirName] = dir;
                return;
            }
            entries.forEach((entry) =>
            {
                if (entry.isDirectory() && entry.name !== "node_modules" && !entry.name.startsWith(".")) findOpDirs(path.join(dir, entry.name));
            });
        };
        // scanning all ops dirs is slow on servers with many ops, so known layouts are tried first and the scan is only the fallback
        let scanned = false;
        const scanOpDirs = () =>
        {
            if (scanned) return;
            scanned = true;
            opsDirs.forEach(findOpDirs);
        };
        const findOpDir = (opName) =>
        {
            if (opDirsByName.hasOwnProperty(opName)) return opDirsByName[opName];
            if (!/^Ops(\.\w+)+$/.test(opName)) return null;
            const collection = opName.split(".").slice(0, 3).join(".");
            for (let i = 0; i < opsDirs.length; i++)
            {
                const candidates = [
                    path.join(opsDirs[i], opName),
                    path.join(opsDirs[i], collection, opName),
                    path.join(opsDirs[i], "base", opName),
                    path.join(opsDirs[i], "users", opName),
                    path.join(opsDirs[i], "patches", collection, opName),
                    path.join(opsDirs[i], "teams", collection, opName),
                    path.join(opsDirs[i], "extensions", collection, opName)
                ];
                for (let j = 0; j < candidates.length; j++)
                {
                    if (isOpDir(candidates[j], opName))
                    {
                        opDirsByName[opName] = candidates[j];
                        return candidates[j];
                    }
                }
            }
            scanOpDirs();
            if (opDirsByName.hasOwnProperty(opName)) return opDirsByName[opName];
            return null;
        };

        const readOpJson = (opName) =>
        {
            try
            {
                return JSON.parse(fs.readFileSync(path.join(findOpDir(opName), opName + ".json"), "utf8"));
            }
            catch (e)
            {
                return null;
            }
        };

        // only needed for ops without a name, reads the json of the known ops first and only scans when the id is not among them
        /** @type {Object<String, String>} */
        const opNamesById = {};

        /** @type {Object<String, Boolean>} */
        const idsRead = {};
        const readOpIds = () =>
        {
            Object.keys(opDirsByName).forEach((opName) =>
            {
                if (idsRead[opName]) return;
                idsRead[opName] = true;
                const opJson = readOpJson(opName);
                if (opJson && opJson.id && !opNamesById.hasOwnProperty(opJson.id)) opNamesById[opJson.id] = opName;
            });
        };
        const findOpNameById = (opId) =>
        {
            readOpIds();
            if (!opNamesById.hasOwnProperty(opId))
            {
                scanOpDirs();
                readOpIds();
            }
            return opNamesById[opId];
        };

        /** @type {{name: String, id: String, dir: String}[]} */
        const ops = [];

        /** @type {String[]} */
        const missing = [];
        const addOps = (patch) =>
        {
            if (!patch || !patch.ops) return;
            patch.ops.forEach((op) =>
            {
                let opName = null;
                let opJson = null;
                if (op.objName && findOpDir(op.objName))
                {
                    opJson = readOpJson(op.objName);
                    if (opJson && (!op.opId || opJson.id === op.opId)) opName = op.objName;
                }
                if (!opName && op.opId)
                {
                    opName = findOpNameById(op.opId);
                    opJson = opName ? readOpJson(opName) : null;
                }
                if (!opName || !opJson)
                {
                    const missingOp = op.objName ? op.objName + (op.opId ? " (" + op.opId + ")" : "") : op.opId;
                    if (missingOp && !missing.includes(missingOp)) missing.push(missingOp);
                    return;
                }
                if (ops.some((usedOp) => { return usedOp.name === opName; })) return;

                const opDir = findOpDir(opName);
                ops.push({ "name": opName, "id": opJson.id, "dir": opDir });
                this.addOpToLookup(opJson.id, opName);

                const subPatchFile = path.join(opDir, BuildUtil.SUBPATCH_ATTACHMENT_NAME);
                if (fs.existsSync(subPatchFile))
                {
                    try
                    {
                        addOps(JSON.parse(fs.readFileSync(subPatchFile, "utf8")));
                    }
                    catch (e)
                    {
                        missing.push("ops of subpatch op " + opName + " (" + e.message + ")");
                    }
                }
            });
        };
        addOps(patchJson);

        this._missingOps = missing;
        if (missing.length > 0 && !config.options?.ignoreMissingOps) throw new Error("ops not found in " + opsDirs.join(", ") + ":\n\n    - " + missing.join("\n    - ") + "\n");
        this._ops = ops;

        this._dependencyOps = [];
        ops.forEach((op) =>
        {
            const opJson = readOpJson(op.name);
            if (!opJson || !opJson.dependencies) return;
            opJson.dependencies.filter((dep) => { return dep.type === "op" && dep.src; }).forEach((dep) =>
            {
                const opName = dep.src.startsWith("Ops.") ? dep.src : findOpNameById(dep.src);
                const dependencyJson = opName ? readOpJson(opName) : null;
                if (!dependencyJson) return;
                if (ops.concat(this._dependencyOps).some((usedOp) => { return usedOp.name === opName; })) return;
                this._dependencyOps.push({ "name": opName, "id": dependencyJson.id, "dir": findOpDir(opName) });
            });
        });
    }

    /**
     * ops used in the patch and its subpatch ops, see collectOps
     *
     * @returns {{name: String, id: String, dir: String}[]}
     */
    getOps()
    {
        return this._ops;
    }

    /**
     * ops that are not in the patch, but other ops depend on them
     *
     * @returns {{name: String, id: String, dir: String}[]}
     */
    getDependencyOps()
    {
        return this._dependencyOps;
    }

    /**
     * subpatch attachments of the used ops, sorted by path so op id replacements stay the same between builds
     *
     * @returns {String[]}
     */
    getSubPatchFiles()
    {
        return this._ops
            .map((op) => { return path.join(op.dir, BuildUtil.SUBPATCH_ATTACHMENT_NAME); })
            .filter((file) => { return fs.existsSync(file); })
            .map((file) => { return { "file": file, "key": file.split(path.sep).join("/") }; })
            .sort((a, b) => { return a.key < b.key ? -1 : (a.key > b.key ? 1 : 0); })
            .map((entry) => { return entry.file; });
    }

    /**
     * @param {import("./webpack.config").CablesWebpackConfig} config
     * @param {Object} patchJson
     */
    prepareOpIds(config, patchJson)
    {
        const combineJs = config.options?.hasOwnProperty("combinejs") ? config.options.combinejs : true;
        const subPatchFiles = this.getSubPatchFiles();
        const subPatches = subPatchFiles.map((subPatchFile) =>
        {
            try
            {
                return JSON.parse(fs.readFileSync(subPatchFile, "utf8"));
            }
            catch (e)
            {
                return null;
            }
        });
        this._opIdReplacements = this._buildUtil.getOpIdReplacements(patchJson, subPatches, combineJs);
    }

    /**
     * @returns {Object<String, String>}
     */
    getOpIdReplacements()
    {
        return this._opIdReplacements;
    }

    /**
     * @param {import("./webpack.config").CablesWebpackConfig} config
     * @returns {String}
     */
    getJsDir(config)
    {
        if (config.options?.flat) return config.output.path;
        return path.join(config.output.path, "js");
    }

    /**
     * @param {Object} patchJson
     * @param {String} service
     * @returns {{time: String, service: String, exportNumber: Number}}
     */
    getExportInfo(patchJson, service)
    {
        const now = new Date();
        const pad = (num) => { return String(num).padStart(2, "0"); };
        return {
            "time": now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate()) + " " + pad(now.getHours()) + ":" + pad(now.getMinutes()),
            "service": service,
            "exportNumber": patchJson.exports || patchJson.export?.exportNumber || 0
        };
    }

    /**
     * @param {Object} patchJson
     * @returns {String}
     */
    getExportName(patchJson)
    {
        return sanitizeFileName(String(patchJson.name || "patch")).replace(/ /g, "_");
    }

    /**
     * @param {import("./webpack.config").CablesWebpackConfig} config
     * @returns {String}
     */
    getJsPath(config)
    {
        return this._buildUtil.getJsPath(config.options?.flat);
    }

    /**
     * @param {import("./webpack.config").CablesWebpackConfig} config
     * @returns {String}
     */
    getAssetDir(config)
    {
        if (config.options?.flat) return config.output.path;
        return path.join(config.output.path, "assets");
    }

    /**
     * @param {import("./webpack.config").CablesWebpackConfig} config
     * @returns {String}
     */
    getAssetPath(config)
    {
        return this._buildUtil.getAssetPath(config.options?.flat);
    }

    /**
     * @param {import("./webpack.config").CablesWebpackConfig} config
     * @param {Object} patchJson
     */
    prepareAssets(config, patchJson)
    {
        const sourceDir = this.getAssetSourceDir(config);
        /** @type {Object<String, String>} */
        const replacements = {};

        /** @type {{from: String, to: String}[]} */
        const files = [];

        /** @type {String[]} */
        const warnings = [];

        /** @type {String[]} */
        const names = [];

        const projectDir = path.resolve(path.dirname(config.entry));
        const libraryDir = this.getAssetLibraryDir(config);
        const keepPaths = config.options?.type === BuildUtil.BUILD_TYPE_PATCH;
        const getExportValue = (name) =>
        {
            // same values as the web export
            const prefix = keepPaths && !name.startsWith("library/") ? "./" : "";
            return prefix + this.getAssetPath(config) + name;
        };

        /** @type {Object<String, String>} */
        const namesBySource = {};

        const getLocalFile = (value) =>
        {
            if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value) && !value.startsWith("file:")) return null;
            let file = value;
            try
            {
                if (value.startsWith("file:")) file = fileURLToPath(value);
            }
            catch (e)
            {
                return null;
            }
            if (!path.isAbsolute(file) || (file.startsWith("/assets/") && !fs.existsSync(file))) file = path.resolve(projectDir, file.replace(/^\//, ""));
            return fs.existsSync(file) && fs.statSync(file).isFile() ? file : null;
        };

        const addValue = (value) =>
        {
            if (replacements.hasOwnProperty(value)) return;

            let source = null;
            let name = null;
            const asset = this._buildUtil.getAssetName(value);
            if (asset && asset.file.startsWith("library/"))
            {
                source = path.join(libraryDir, asset.file.substring("library/".length));
                if (!this.isPathInside(libraryDir, source)) source = null;
                name = keepPaths ? asset.file : asset.name;
            }
            else if (asset && this.isPathInside(sourceDir, path.join(sourceDir, asset.file)) && fs.existsSync(path.join(sourceDir, asset.file)))
            {
                source = path.join(sourceDir, asset.file);
                name = keepPaths ? asset.file : asset.name;
            }
            else
            {
                source = getLocalFile(value);
                if (source)
                {
                    const relative = path.relative(projectDir, source);
                    const inProject = !relative.startsWith("..") && !path.isAbsolute(relative);
                    name = (inProject ? relative : path.basename(source)).split(path.sep).join(keepPaths ? "/" : "_");
                    if (inProject && name.startsWith("assets_")) name = name.substring("assets_".length);
                    if (inProject && name.startsWith("assets/")) name = name.substring("assets/".length);
                }
            }

            if (!source || !this.isAllowedAsset(config, source) || !fs.existsSync(source))
            {
                const isRemote = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) && !value.startsWith("file:");
                if (!isRemote && value !== "0") warnings.push("asset used in patch is missing: " + value);
                return;
            }

            if (namesBySource.hasOwnProperty(source))
            {
                replacements[value] = getExportValue(namesBySource[source]);
                return;
            }
            // different files with the same name get a number
            let uniqueName = name;
            for (let i = 1; names.includes(uniqueName); i++)
            {
                const ext = path.extname(name);
                uniqueName = name.substring(0, name.length - ext.length) + "_" + i + ext;
            }
            names.push(uniqueName);
            namesBySource[source] = uniqueName;
            replacements[value] = getExportValue(uniqueName);
            files.push({ "from": source, "to": uniqueName });
        };

        this._buildUtil.getFilePortValues(patchJson).forEach(addValue);
        this.getSubPatchFiles().forEach((subPatchFile) =>
        {
            try
            {
                this._buildUtil.getFilePortValues(JSON.parse(fs.readFileSync(subPatchFile, "utf8"))).forEach(addValue);
            }
            catch (e)
            {
                warnings.push("failed to read subpatch " + subPatchFile + ": " + e.message);
            }
        });

        this._assets = { "replacements": replacements, "files": files, "warnings": warnings };
    }

    /**
     * @returns {Object<String, String>}
     */
    getAssetReplacements()
    {
        return this._assets.replacements;
    }

    /**
     * @returns {{from: String, to: String}[]}
     */
    getAssetFiles()
    {
        return this._assets.files;
    }

    /**
     * @returns {String[]}
     */
    getAssetWarnings()
    {
        return this._assets.warnings;
    }

    /**
     * @param {import("./webpack.config").CablesWebpackConfig} config
     * @returns {String}
     */
    getJsonFileName(config)
    {
        const givenName = config.options?.jsonfilename;
        if (givenName) return path.basename(givenName, path.extname(givenName)) + ".json";
        return path.basename(config.entry, ".cables") + ".json";
    }

    /**
     *
     * @template T
     * @param {T} target
     * @param {Object} source
     * @returns {T}
     */
    mergeConfig(target, source)
    {
        const isMergeable = (value) =>
        {
            if (Array.isArray(value)) return true;
            if (!value || typeof value !== "object") return false;
            const proto = Object.getPrototypeOf(value);
            return proto === Object.prototype || proto === null;
        };
        return deepmerge(target, source, { "isMergeableObject": isMergeable });
    }

    getOpDependencies()
    {
        return this._opDependencies;
    }

    addOpDependency(src, type = "commonjs", moduleExport = null)
    {
        const existingDependency = this._opDependencies.find((dep) => { return dep.src === src && dep.type === type && dep.export === moduleExport; });
        if (!existingDependency)
        {
            this._opDependencies.push({
                "src": src,
                "type": type,
                "export": moduleExport
            });
        }
    }

    getCoreLibs()
    {
        return this._coreLibs;
    }

    /**
     * already built js files of the export, the minify step reads them from their source and writes them minified
     *
     * @returns {{source: String, target: String, module: Boolean}[]}
     */
    getCopiedJsFiles()
    {
        return this._copiedJsFiles;
    }

    /**
     * @param {{from: String, to: String}[]} files
     */
    setExportedAssets(files)
    {
        this._exportedAssets = files;
    }

    /**
     * @returns {{assets: {from: String, to: String}[], missingOps: String[], warnings: String[]}}
     */
    getBuildInfo()
    {
        return { "assets": this._exportedAssets, "missingOps": this._missingOps, "warnings": this.getAssetWarnings() };
    }

    /**
     * copies an already built file into the export, with minify on js files are written by the minify step instead, like on the web
     *
     * @param {import("./webpack.config").CablesWebpackConfig} config
     * @param {String} source
     * @param {String} target
     * @param {Boolean} [module=false]
     */
    copyJsFile(config, source, target, module = false)
    {
        if (!fs.existsSync(source)) throw new Error("file not found: " + source);
        const minify = config.options?.hasOwnProperty("minify") ? config.options.minify : true;
        if (!minify || !target.endsWith(".js"))
        {
            fs.mkdirSync(path.dirname(target), { "recursive": true });
            fs.copyFileSync(source, target);
            return;
        }
        if (this._copiedJsFiles.some((file) => { return file.target === target; })) return;
        this._copiedJsFiles.push({ "source": source, "target": target, "module": module });
    }

    addCoreLib(coreLib)
    {
        if (!this._coreLibs.includes(coreLib))
        {
            this._coreLibs.push(coreLib);
        }
    }

    addCoreLibs(coreLibs)
    {
        coreLibs.forEach((coreLib) =>
        {
            this.addCoreLib(coreLib);
        });
    }

    addOpToLookup(opId, opName)
    {
        this._opLookUp.ids[opId] = opName;
        this._opLookUp.names[opName] = opId;
    }

    /**
     * @returns {Object<String, String>}
     */
    getOpLookupIds()
    {
        return this._opLookUp.ids;
    }

    getOpNameById(opId)
    {
        return this._opLookUp.ids[opId];
    }

    /**
     * copy of the patch with the objName of every op set from its opId,
     * .cables files and subpatch attachments only reliably have the opId, stored names can be outdated
     *
     * @param {Object} p
     * @returns {Object}
     */
    getPatchWithOpNames(p)
    {
        const project = JSON.parse(JSON.stringify(p));
        if (!project.ops) return project;
        project.ops.forEach((op) =>
        {
            if (op.opId)
            {
                const objName = this.getOpNameById(op.opId);
                if (objName) op.objName = objName;
                else delete op.objName;
            }
            else if (op.objName)
            {
                this._log.warn("NO OPID IN EXPORT", p.shortId, op.objName);
            }
        });
        return project;
    }

    makeExportable(p, keepAlso = [])
    {
        return this._buildUtil.makeExportable(this.getPatchWithOpNames(p), keepAlso);
    }

    /**
     * minify like the web export: uglify, only mangle, compressing takes much longer for little gain
     *
     * @returns {TerserPlugin[]}
     */
    getMinimizer()
    {
        return [
            new TerserPlugin({
                "minify": TerserPlugin.uglifyJsMinify,
                "extractComments": false,
                "terserOptions": {
                    "compress": false,
                    "mangle": true,
                    "output": {
                        "comments": false
                    }
                }
            })
        ];
    }

    removeEmptyChunk(name = "main.js")
    {
        return {
            "apply": function (compiler)
            {
                compiler.hooks.thisCompilation.tap("RemoveEmptyChunk", (compilation) =>
                {
                    compilation.hooks.processAssets.tapAsync(
                        {
                            "name": "RemoveEmptyChunk",
                            "stage": compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_OPTIMIZE
                        },
                        (assets, callback) =>
                        {
                            for (const assetName of Object.keys(assets))
                            {
                                if (assetName.startsWith(name))
                                {
                                    delete assets[assetName];
                                }
                            }
                            callback();
                        }
                    );
                });
            }
        };
    }

}
