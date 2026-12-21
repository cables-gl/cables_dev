import fs from "fs";
import jsonfile from "jsonfile";
import path from "path";

import SharedUtil from "./shared_util.js";
import { UtilProvider } from "./util_provider.js";

/** @typedef {import("cables-shared-client").OpDoc} OpDoc */

/**
 * @typedef {Object} OpDocsCache
 * @property {number} generated
 * @property {OpDoc[]} opDocs
 * @property {{build?: String, core?: Object<String, String>, extensions?: Object<String, String>}} [signature]
 */

/** @typedef {Pick<OpDoc, "id" | "name">} OpLookupEntry */

/**
 * @abstract
 */
export default class SharedDocUtil extends SharedUtil
{
    constructor(utilProvider, rebuildCache = false)
    {
        super(utilProvider);

        this.OP_LOOKUP_CACHE = "op-lookup";
        this.OP_DOCS_CACHE = "op-docs";

        this.opdocsFilename = this._cables.getOpDocsFile();
        this.opLookupFilename = this._cables.getOpLookupFile();

        /** @type {boolean|string} */
        this._rebuildOpDocCache = rebuildCache;
        this.cachedOpDocs = null;
        this.cachedLookup = null;
        this._deferCacheWrites = false;
        this._deferredCaches = {};

        let watchFiles = !this._cables.getConfig().caching || this._cables.getConfig().caching.backend === "file";
        this.updateOpLookupFromFile(() =>
        {
            if (watchFiles) fs.watch(this.opLookupFilename, () => { return this.updateOpLookupFromFile(); });
            this.afterInitialCacheLoad(this.OP_LOOKUP_CACHE);
        });

        this.updateOpDocsFromFile(() =>
        {
            if (watchFiles) fs.watch(this.opdocsFilename, () => { return this.updateOpDocsFromFile(); });
            this.afterInitialCacheLoad(this.OP_DOCS_CACHE);
        });

    }

    afterInitialCacheLoad(cache) {}

    updateOpDocsFromFile(cb = null)
    {
        jsonfile.readFile(this.opdocsFilename).then((data) =>
        {
            this._log.info("reloaded opdocs cache json file!");
            if (data) this.setCachedOpDocs(data);
            if (cb) cb(null, data);
        }).catch((e) =>
        {
            this._log.info("failed to reload opdocs cache json file", this.opdocsFilename, e.message);
            if (cb) cb(e, null);
        });
    }

    updateOpLookupFromFile(cb = null)
    {
        jsonfile.readFile(this.opLookupFilename).then((data) =>
        {
            if (data) this.setCachedLookup(data);
            if (cb) cb(null, data);
        }).catch((e) =>
        {
            this._log.info("failed to reload oplookup cache json file", this.opLookupFilename, e.message);
            if (cb) cb(e, null);
        });
    }

    get utilName()
    {
        return UtilProvider.DOCS_UTIL;
    }

    getDocForOp(opName, docs = null)
    {
        if (!opName) return null;
        if (!this._opsUtil.isOpNameValid(opName)) return null;

        if (this._opsUtil.isCoreOp(opName))
        {
            if (!docs) docs = this.getOpDocs();
            for (let i = 0; i < docs.length; i++)
            {
                if (docs[i].name === opName)
                {
                    return docs[i];
                }
            }
            const fromFile = this.getOpDocsFromFile(opName);
            if (fromFile) fromFile.name = opName;
            return fromFile;
        }
        else
        {
            let collectionDocs = [];
            const collection = this._opsUtil.getCollectionName(opName);
            collectionDocs = this.getCollectionOpDocs(collection);
            let opDocs = collectionDocs.find((doc) => { return doc.name === opName; });
            if (!opDocs)
            {
                const fromFile = this.getOpDocsFromFile(opName);
                if (fromFile) fromFile.name = opName;
                opDocs = fromFile;
            }
            return opDocs;
        }
    }

    /**
     * @param {string} opName
     * @returns {OpDoc|null}
     */
    getOpDocsFromFile(opName)
    {
        const p = this._opsUtil.getOpAbsoluteJsonFilename(opName);
        try
        {
            const o = jsonfile.readFileSync(p);
            if (o) return this.makeImportable(o);
        }
        catch (e) {}
        return null;
    }

    getOpDocMd(opName)
    {
        if (this._opsUtil.isOpNameValid(opName))
        {
            const fn = this._opsUtil.getOpAbsoluteMarkdownFilename(opName);
            if (fn)
            {
                try
                {
                    return fs.readFileSync(fn, "utf8");
                }
                catch (e) { return null; }
            }
        }
        return null;
    }

    getCoreLibs(project)
    {
        if (!project || !project.ops) return [];
        let coreLibs = [];
        let usedOpsNames = {};
        project.ops.forEach((op) =>
        {
            usedOpsNames[op.opId] = this._opsUtil.getOpNameById(op.opId);
        });
        usedOpsNames = Object.values(usedOpsNames);
        for (let i = 0; i < usedOpsNames.length; i++)
        {
            const opName = usedOpsNames[i];
            if (this._opsUtil.isOpNameValid(opName))
            {
                const filename = this._opsUtil.getOpJsonPath(opName);
                try
                {
                    const obj = jsonfile.readFileSync(filename);
                    if (obj.coreLibs) coreLibs = coreLibs.concat(obj.coreLibs);
                }
                catch (ex) { if (!fs.existsSync(filename)) this._log.error("could not find/parse opdocs", opName, filename); }
            }
        }
        coreLibs = this._helperUtil.uniqueArray(coreLibs);
        return coreLibs;
    }

    getProjectOpDependencies(project, includeTypeOp = false)
    {
        if (!project || !project.ops) return [];

        let projectDependencies = [];
        let usedOpsNames = {};
        project.ops.forEach((op) =>
        {
            usedOpsNames[op.opId] = this._opsUtil.getOpNameById(op.opId);
        });
        let subPatchOps = this._subPatchOpUtil.getOpsUsedInSubPatches(project);
        subPatchOps.forEach((op) =>
        {
            usedOpsNames[op.opId] = this._opsUtil.getOpNameById(op.opId);
        });
        usedOpsNames = Object.values(usedOpsNames);
        const opDocs = this.getOpDocsForCollections(usedOpsNames);
        let allDocs = null;
        for (let i = 0; i < opDocs.length; i++)
        {
            const opDoc = opDocs[i];
            if (!opDoc.name || !usedOpsNames.includes(opDoc.name)) continue;
            if (opDoc.dependencies)
            {
                const opDeps = opDoc.dependencies.filter((dep) => { return dep.type && dep.type !== "npm" && dep.type !== "lib" && dep.type !== "corelib"; });
                for (let j = 0; j < opDeps.length; j++)
                {
                    const dep = opDeps[j];
                    if (!projectDependencies.some((projectDependency) => { return projectDependency.src === dep.src; }))
                    {
                        if (dep.type === "op")
                        {
                            const opName = this._opsUtil.getOpNameById(dep.src) || dep.src;
                            if (this._opsUtil.isOpNameValid(opName))
                            {
                                if (!allDocs) allDocs = this.getOpDocs();
                                const dependencyDoc = this.getDocForOp(opName, allDocs);
                                if (dependencyDoc && dependencyDoc.dependencies)
                                {
                                    // do we need recursion here?!
                                    dependencyDoc.dependencies.filter((d) => { return d.type && d.type !== "npm" && d.type !== "op" && d.type !== "lib" && d.type !== "corelib"; }).forEach((opDep) =>
                                    {
                                        if (!projectDependencies.some((projectDependency) => { return projectDependency.src === opDep.src; }))
                                        {
                                            const dependencyDep = {
                                                "type": opDep.type,
                                                "src": opDep.src,
                                                "op": dependencyDoc.name,
                                                "opId": dependencyDoc.id
                                            };
                                            if (opDep.export) dependencyDep.export = opDep.export;
                                            projectDependencies.push(dependencyDep);
                                        }
                                    });
                                }

                                if (includeTypeOp)
                                {
                                    const opDep = {
                                        "type": dep.type,
                                        "src": dep.src,
                                        "op": opDoc.name,
                                        "opId": opDoc.id
                                    };
                                    projectDependencies.push(opDep);
                                }
                            }
                        }
                        else
                        {
                            const opDep = {
                                "type": dep.type,
                                "src": dep.src,
                                "op": opDoc.name,
                                "opId": opDoc.id
                            };
                            if (dep.export) opDep.export = dep.export;
                            projectDependencies.push(opDep);
                        }

                    }
                }
            }
        }
        return projectDependencies;
    }

    /**
     *
     * @param {boolean} filterOldVersions
     * @param {boolean} filterDeprecated
     * @returns {OpDoc[]}
     */
    getOpDocs(filterOldVersions = false, filterDeprecated = false)
    {

        /** @type {OpDoc[]} */
        let opDocs = [];
        if (this._rebuildOpDocCache)
        {
            let rebuildOpName = null;
            if (this._rebuildOpDocCache !== true) rebuildOpName = this._rebuildOpDocCache;
            this._rebuildOpDocCache = false;

            try
            {
                const dir = fs.readdirSync(this._cables.getCoreOpsPath());

                const nameLookup = {};
                const idLookup = {};

                for (const i in dir)
                {
                    const opName = dir[i];
                    if (!this._opsUtil.isOpNameValid(opName)) continue;

                    let opDoc = null;
                    if (!rebuildOpName)
                    {
                        opDoc = this.buildOpDocs(opName);
                    }
                    else
                    {
                        if (opName === rebuildOpName)
                        {
                            opDoc = this.buildOpDocs(opName);
                        }
                        else
                        {
                            if (this.getCachedOpLookup())
                            {
                                const cachedOpDocs = this.getCachedOpDocs();
                                opDoc = this.getDocForOp(opName, cachedOpDocs.opDocs);
                                if (!opDoc) opDoc = this.buildOpDocs(opName);
                            }
                        }
                    }
                    if (opDoc)
                    {
                        opDocs.push(opDoc);
                        const opid = opDoc.id;
                        if (opid)
                        {
                            if (!nameLookup.hasOwnProperty(opName))
                            {
                                nameLookup[opName] = opid;
                            }
                            else
                            {
                                this._log.error("DUPLICATE OP NAME:", opName, opid);
                            }

                            if (!idLookup.hasOwnProperty(opid))
                            {
                                idLookup[opid] = opName;
                            }
                            else
                            {
                                this._log.error("DUPLICATE OP ID:", opid, opName, idLookup[opid]);
                            }
                        }
                        else
                        {
                            this._log.error("NO OP ID", opName);
                        }
                    }
                    else if (!rebuildOpName)
                    {
                        this._opsUtil.opJsonValid(opName, true);
                    }
                }

                opDocs = this._opsUtil.addVersionInfoToOps(opDocs, true);
                const newCache = {
                    "generated": Date.now(),
                    "opDocs": opDocs
                };

                let filteredOpDocs = [];
                if (filterDeprecated || filterOldVersions)
                {
                    for (let i = 0; i < opDocs.length; i++)
                    {
                        const opDoc = opDocs[i];
                        if (filterOldVersions && opDoc.oldVersion) continue;
                        if (filterDeprecated && this._opsUtil.isDeprecated(opDoc.name)) continue;
                        filteredOpDocs.push(opDoc);
                    }
                }
                else
                {
                    filteredOpDocs = opDocs;
                }

                this.setCachedOpDocs(newCache);
                this._writeCache(this.OP_DOCS_CACHE, newCache);
                return filteredOpDocs;
            }
            catch (e)
            {
                this._rebuildOpDocCache = true;
                this._log.warn("failed to rebuild opdoc cache", e);
            }
        }
        else
        {
            const cachedOpDocs = this.getCachedOpDocs();
            if (cachedOpDocs && cachedOpDocs.opDocs)
            {
                cachedOpDocs.opDocs = this._opsUtil.addVersionInfoToOps(cachedOpDocs.opDocs);
                let filteredOpDocs = [];
                if (filterDeprecated || filterOldVersions)
                {
                    for (let i = 0; i < cachedOpDocs.opDocs.length; i++)
                    {
                        const opDoc = cachedOpDocs.opDocs[i];
                        if (filterOldVersions && opDoc.oldVersion) continue;
                        if (filterDeprecated && this._opsUtil.isDeprecated(opDoc.name)) continue;
                        filteredOpDocs.push(opDoc);
                    }
                }
                else
                {
                    filteredOpDocs = cachedOpDocs.opDocs;
                }
                return filteredOpDocs;
            }
            else
            {
                this._rebuildOpDocCache = true;
                return this.getOpDocs(filterOldVersions, filterDeprecated);
            }
        }
    }

    getCachedOpLookup(updateCache = true)
    {
        const cachedLookup = this.getCachedLookup();
        if (!cachedLookup)
        {
            const emptyLookup = { "names": {}, "ids": {} };
            try
            {
                let removeOps = [];
                let fileLookUp = null;
                try
                {
                    fileLookUp = jsonfile.readFileSync(this.opLookupFilename);
                }
                catch (e)
                {
                    this._log.warn("error reading oplookup file", this.opLookupFilename, e.message);
                    fileLookUp = emptyLookup;
                }
                // cached before checking the ops, op lookups during the check must not read the file again
                this.setCachedLookup(fileLookUp);
                if (fileLookUp && fileLookUp.ids && fileLookUp.names)
                {
                    const idsAndNames = {};

                    const allOpNames = Object.keys(fileLookUp.names);
                    for (let j = 0; j < allOpNames.length; j++)
                    {
                        const currentOpName = allOpNames[j];
                        const idForCurrentName = fileLookUp.names[currentOpName];
                        if (!idsAndNames.hasOwnProperty(idForCurrentName)) idsAndNames[idForCurrentName] = [];
                        idsAndNames[idForCurrentName].push(currentOpName);
                    }

                    const idsWithNames = Object.keys(idsAndNames);
                    for (let i = 0; i < idsWithNames.length; i++)
                    {
                        const opId = idsWithNames[i];
                        const opNamesForId = idsAndNames[opId];
                        for (let j = 0; j < opNamesForId.length; j++)
                        {
                            const opName = opNamesForId[j];
                            // missing ops are removed from the lookup once after the loop, not one by one
                            if (!this._opsUtil.opFileExists(opName, false))
                            {
                                removeOps.push(opName);
                            }

                            if (fileLookUp.ids[opId] !== opName)
                            {
                                removeOps.push(opName);
                            }
                        }
                    }
                }
                if (updateCache) this.removeOpNamesFromLookup(removeOps);
            }
            catch (e)
            {
                this.setCachedLookup(emptyLookup);
            }

        }
        return this.getCachedLookup();
    }

    /**
     *
     * @param {String} opId
     * @param {String} opName
     */
    addOpToLookup(opId, opName)
    {
        this.addOpsToLookup([{ "id": opId, "name": opName }]);
    }

    /**
     *
     * @param {String[]} opNames
     * @returns
     */
    removeOpNamesFromLookup(opNames)
    {
        if (!opNames) return;
        let changed = false;
        if (opNames.length === 0)
        {
            return;
        }
        const cachedLookup = this.getCachedOpLookup(false);
        for (let i = 0; i < opNames.length; i++)
        {
            const opName = opNames[i];
            if (!opName) continue;
            if (!cachedLookup || !cachedLookup.ids || !cachedLookup.names)
            {
                this._log.warn("no cache of op lookup table during rename!");
                continue;
            }
            let opId = null;
            if (cachedLookup.names[opName])
            {
                opId = cachedLookup.names[opName];
            }

            if (opId)
            {
                if (cachedLookup.ids[opId] === opName) delete cachedLookup.ids[opId];
                delete cachedLookup.names[opName];
                changed = true;
            }
        }
        if (changed)
        {
            this._writeCache(this.OP_LOOKUP_CACHE, cachedLookup);
        }
    }

    /**
     *
     * @param {String} opName
     * @returns
     */
    removeOpNameFromLookup(opName)
    {
        if (!opName) return;
        this.removeOpNamesFromLookup([opName]);
    }

    /**
     *
     * @param {OpLookupEntry[]} ops
     * @param {Boolean} [clearFiles]
     * @param {Boolean} [haltOnError]
     */
    addOpsToLookup(ops, clearFiles = false, haltOnError = false)
    {
        if (!ops || ops.length === 0) return;
        if (clearFiles) this._log.info("rewriting caches with", ops.length, "ops");
        let cachedLookup = this.getCachedOpLookup(false);
        let changed = clearFiles || !cachedLookup || !cachedLookup.ids || !cachedLookup.names;
        if (clearFiles || !cachedLookup) cachedLookup = {};
        if (clearFiles || !cachedLookup.ids) cachedLookup.ids = {};
        if (clearFiles || !cachedLookup.names) cachedLookup.names = {};
        ops.forEach((op) =>
        {
            if (op && op.name && op.id)
            {
                let error = false;
                if (cachedLookup.names[op.name] && cachedLookup.names[op.name] !== op.id)
                {
                    this._log.debug("FIXING DUPLICATE OP NAME", op.name, op.id, cachedLookup.names[op.name]);
                    const opDocs = this.getOpDocsFromFile(op.name);
                    if (opDocs)
                    {
                        cachedLookup.names[op.name] = opDocs.id;
                        cachedLookup.ids[opDocs.id] = op.name;
                        changed = true;
                    }
                    else
                    {
                        this._log.warn("- failed, no opdocs file", op.name, op.id, cachedLookup.names[op.name]);
                        error = true;
                    }
                }

                const cachedName = cachedLookup.ids[op.id];
                if (cachedLookup.ids[op.id] && cachedName !== op.name)
                {
                    const opDocs = this.getOpDocsFromFile(cachedName);
                    if (opDocs && opDocs.id === op.id)
                    {
                        const cachedIsCore = this._opsUtil.isCoreOp(cachedName);
                        const opIsCore = this._opsUtil.isCoreOp(op.name);
                        if (cachedIsCore !== opIsCore && this.preferCoreOpsOnDuplicateId())
                        {
                            if (!opIsCore)
                            {
                                this._log.warn("DUPLICATE OP ID: Ignoring op", op.id, op.name, "keeping", cachedName);
                                return;
                            }
                            this._log.warn("DUPLICATE OP ID: Using op", op.id, op.name, "instead of", cachedName);
                        }
                        else
                        {
                            this._log.error("DUPLICATE OP ID!!!", op.id, op.name, cachedLookup.ids[op.id]);
                            error = true;
                        }
                    }
                }

                if (error && haltOnError) throw new Error("OP LOOKUP CONSISTENCY ERROR! " + op.id + " " + op.name + " " + cachedLookup.ids[op.id]);
                if (!error)
                {
                    if (cachedLookup.ids[op.id] !== op.name)
                    {
                        changed = true;
                        cachedLookup.ids[op.id] = op.name;
                    }
                    if (cachedLookup.names[op.name] !== op.id)
                    {
                        changed = true;
                        cachedLookup.names[op.name] = op.id;
                    }
                }
            }
        });
        for (const oldName in cachedLookup.names)
        {
            const oldId = cachedLookup.names[oldName];
            if (cachedLookup.ids[oldId] !== oldName)
            {
                delete cachedLookup.names[oldName];
                changed = true;
            }
        }
        this.setCachedLookup(cachedLookup);
        if (changed)
        {
            this._writeCache(this.OP_LOOKUP_CACHE, cachedLookup);
        }
    }

    replaceOpNameInLookup(oldName, newName)
    {
        if (!oldName || !newName) return;
        let cachedLookup = this.getCachedOpLookup(false);
        if (!cachedLookup || !cachedLookup.ids || !cachedLookup.names)
        {
            this._log.warn("no cache of op lookup table during rename!");
            return;
        }
        let opId = null;
        if (cachedLookup.names[oldName]) opId = cachedLookup.names[oldName];
        if (opId)
        {
            cachedLookup.ids[opId] = newName;
            delete cachedLookup.names[oldName];
            cachedLookup.names[newName] = opId;
            this._writeCache(this.OP_LOOKUP_CACHE, cachedLookup);
        }
    }

    /**
     *
     * @param {string} opName
     * @returns {OpDoc}
     */
    buildOpDocs(opName)
    {

        /** @type {Partial<OpDoc>} */
        let docObj = {
            "name": opName,
            "content": ""
        };

        docObj.attachmentFiles = this._opsUtil.getAttachmentFiles(opName) || [];

        const jsonFilename = this._opsUtil.getOpAbsoluteJsonFilename(opName);

        const parts = opName.split(".");
        const shortName = parts[parts.length - 1];

        if (!shortName) this._log.warn("no shortname ?", parts);

        parts.pop();
        const namespace = parts.join(".");

        let js = null;
        try
        {
            js = jsonfile.readFileSync(jsonFilename);
        }
        catch (e)
        {
            if (fs.existsSync(jsonFilename))
            {
                // try to read again to avoid raceconditons on different nodes
                try
                {
                    js = jsonfile.readFileSync(jsonFilename);
                }
                catch (e2)
                {
                    this.removeOpNameFromLookup(opName);
                    return null;
                }
            }
        }

        if (js)
        {
            docObj = { ...docObj, ...this.makeImportable(js) };
            if (js.isReleased) docObj.isReleased = js.isReleased;
        }

        if (docObj.id)
        {
            docObj.shortName = shortName;
            docObj.namespace = namespace;
            docObj.name = opName;
            docObj.nameNoVersion = this._opsUtil.getOpNameWithoutVersion(opName);
            docObj.shortNameDisplay = this._opsUtil.getOpNameWithoutVersion(shortName);
            docObj.version = this._opsUtil.getVersionFromOpName(opName);
            docObj.hasPublicRepo = this._opsUtil.isCoreOp(opName) || this._opsUtil.isExtension(opName);
            docObj.hidden = (this._opsUtil.isDeprecated(opName));

            const mdFile = this._opsUtil.getOpAbsoluteMarkdownFilename(opName);
            try
            {
                const mdFileContent = fs.readFileSync(mdFile);
                if (mdFileContent)
                {
                    docObj.content = mdFileContent.toString();
                }
                else
                {
                    docObj.content = "";
                }
            }
            catch (e) {}
        }
        else
        {
            return null;
        }

        return /** @type {OpDoc} */ (docObj);
    }

    getExtensionOpDocs(extensionName, currentUser)
    {
        let opDocs = [];
        const dirName = this._opsUtil.getExtensionDir(extensionName);
        if (fs.existsSync(dirName))
        {
            const opNames = this._opsUtil.getCollectionOpNames(extensionName);
            opDocs = this._opsUtil.addOpDocsForCollections(opNames, opDocs);
            opDocs = this._opsUtil.addVersionInfoToOps(opDocs);
            opDocs = this._opsUtil.addPermissionsToOps(opDocs, currentUser);
        }
        return opDocs;
    }

    getCollectionOpDocs(collectionName, currentUser = null, opNames = null)
    {
        let opDocs = [];
        if (!collectionName) return opDocs;
        collectionName = this._opsUtil.getCollectionName(collectionName);
        if (this._opsUtil.isCoreOp(collectionName))
        {
            opDocs = this.getOpDocs().filter((opDoc) => { return opDoc.name.startsWith(collectionName); });
        }
        else
        {
            if (!opNames)
            {
                try
                {
                    const docFile = this._opsUtil.getCollectionOpDocFile(collectionName);
                    const collectionDocs = jsonfile.readFileSync(docFile);
                    const foundNames = {};
                    collectionDocs.forEach((collectionDoc) =>
                    {
                        if (!collectionDoc || !collectionDoc.name || foundNames[collectionDoc.name]) return;
                        foundNames[collectionDoc.name] = true;
                        // keep this to update the lookup during runtime...
                        this._opsUtil.getOpIdByObjName(collectionDoc.name);
                        opDocs.push(collectionDoc);
                    });
                }
                catch (e)
                {
                    // file does not exist or is not parseable
                }
            }
            else
            {
                opDocs = this._opsUtil.addOpDocsForCollections(opNames, opDocs);
            }
        }
        opDocs = this._opsUtil.addVersionInfoToOps(opDocs);
        if (currentUser) opDocs = this._opsUtil.addPermissionsToOps(opDocs, currentUser);
        return opDocs;
    }

    hasExample(opname, opDocs)
    {
        const exampleId = this.getExampleProjectId(opname, opDocs);
        return !!exampleId;
    }

    getExampleProjectId(opname, opDocs)
    {
        if (!this._opsUtil.isOpNameValid(opname)) return null;

        if (!opDocs)
        {
            this._log.warn("getExampleProjectId: no opDocs");
            return null;
        }
        if (this._opsUtil.isCoreOp(opname))
        {
            for (const i in opDocs)
            {
                if (opDocs[i].name === opname && opDocs[i].exampleProjectId) return opDocs[i].exampleProjectId;
            }
        }
        else
        {
            const opsFile = this._opsUtil.getOpAbsoluteJsonFilename(opname);
            try
            {
                const otherDocs = jsonfile.readFileSync(opsFile);
                if (otherDocs && otherDocs.exampleProjectId) return otherDocs.exampleProjectId;
            }
            catch (e) {}
        }
        return null;
    }

    /**
     *
     * @param {string} [opName]
     * @returns {Array}
     */
    updateOpDocs(opName)
    {
        if (!opName || this._opsUtil.isCoreOp(opName))
        {
            this._rebuildOpDocCache = opName || true;
            return this.getOpDocs();
        }
        else
        {
            const collectionName = this._opsUtil.getCollectionName(opName);
            return this._opsUtil.buildOpDocsForCollection(collectionName, [opName]);

        }
    }

    deleteOpDocs(opName)
    {
        if (!opName || this._opsUtil.isCoreOp(opName))
        {
            this._rebuildOpDocCache = opName || true;
            return this.getOpDocs();
        }
        else
        {
            const collectionName = this._opsUtil.getCollectionName(opName);
            return this._opsUtil.buildOpDocsForCollection(collectionName);
        }
    }

    cleanOpDocData(obj)
    {
        // remove empty strings etc from array:
        delete obj.name;
        delete obj.collections;
        delete obj.todos;
        if (obj.youtubeids) delete obj.youtubeid;
        if (obj.youtubeids) obj.youtubeids = obj.youtubeids.filter(Boolean);
        if (obj.flags) obj.flags = obj.flags.map((f) => { return f.trim(); }).filter(Boolean);
        if (obj.tags) obj.tags = obj.tags.map((t) => { return t.trim(); }).filter(Boolean);
        if (obj.relatedops)
        {
            for (let i = 0; i < obj.relatedops.length; i++)obj.relatedops[i] = obj.relatedops[i].trim();
            obj.relatedops = obj.relatedops.filter(Boolean);
            if (!obj.relatedops || obj.relatedops.length === 0)
            {
                delete obj.relatedops;
            }
        }
        if (obj.dependencies && obj.dependencies.length === 0) delete obj.dependencies;
        return this._helperUtil.cleanJson(obj);
    }

    /**
     *
     * @param {OpDoc[]} opDocs
     * @param {Boolean} [includeOpDir=false]
     * @returns {OpDoc[]}
     */
    makeReadable(opDocs, includeOpDir = false)
    {
        if (!includeOpDir && this._cables.isLocal()) includeOpDir = true;

        // dereference array, so we do not alter cached values
        const cleanDocs = this._helperUtil.copy(opDocs);
        cleanDocs.forEach((opDoc) =>
        {
            delete opDoc.changelog;
            if (!opDoc.version) delete opDoc.version;
            delete opDoc.versionString;
            delete opDoc.relatedops;
            delete opDoc.collections;

            if (opDoc.newestVersion && (opDoc.newestVersion.name === opDoc.name))
            {
                delete opDoc.newestVersion;
            }

            if (opDoc.dependencies)
            {
                opDoc.dependencies.forEach((dep) =>
                {
                    if (dep.type === "op")
                    {
                        dep.opName = this._opsUtil.getOpNameById(dep.src);
                        const depDocs = this.getDocForOp(dep.opName);
                        if (depDocs && depDocs.oldVersion)
                        {
                            dep.oldVersion = depDocs.oldVersion;
                            dep.newestVersion = depDocs.newestVersion || {};
                            dep.newestVersion.opId = depDocs.id;
                        }
                    }
                });
            }

            if (includeOpDir)
            {
                opDoc.opDir = {
                    "dir": this._opsUtil.getOpSourceDir(opDoc.name),
                    "type": "dev"
                };
            }
        });
        return cleanDocs;
    }

    /**
     *
     * @param {OpDoc} opDoc
     * @returns {OpDoc}
     */
    makeImportable(opDoc)
    {
        if (!opDoc) return /** @type {OpDoc} */ ({});
        const docObj = {};

        docObj.summary = opDoc.summary || "";
        docObj.id = opDoc.id;
        docObj.layout = opDoc.layout;
        docObj.ports = opDoc.ports;
        docObj.authorName = opDoc.authorName || "unknown";
        docObj.docs = opDoc.docs;
        docObj.license = opDoc.license;
        docObj.hasExample = !!opDoc.exampleProjectId;
        docObj.libs = opDoc.libs || [];
        docObj.youtubeids = opDoc.youtubeids || [];
        docObj.created = opDoc.created;
        docObj.exampleProjectId = opDoc.exampleProjectId || "";
        if (opDoc.credits) docObj.credits = opDoc.credits;
        if (opDoc.changelog) docObj.changelog = opDoc.changelog;
        if (opDoc.todos) docObj.todos = opDoc.todos;
        if (opDoc.coreLibs) docObj.coreLibs = opDoc.coreLibs;
        if (opDoc.dependencies && opDoc.dependencies.length > 0) docObj.dependencies = opDoc.dependencies;
        if (opDoc.issues) docObj.issues = opDoc.issues;
        if (opDoc.caniusequery) docObj.caniusequery = opDoc.caniusequery;
        if (opDoc.cloneOf) docObj.cloneOf = opDoc.cloneOf;
        if (opDoc.flags && opDoc.flags.length) docObj.flags = opDoc.flags;
        if (opDoc.tags && opDoc.tags.length) docObj.tags = opDoc.tags;

        return docObj;
    }

    async getAllExtensionDocs(filterOldVersions = false, filterDeprecated = false, publicOnly = true)
    {
        const collectionPath = this._cables.getExtensionOpsPath();
        const extensions = [];
        if (collectionPath)
        {
            let exDirs = [];
            try
            {
                exDirs = await fs.promises.readdir(collectionPath);
            }
            catch (e) {}
            let allOpNames = [];
            exDirs.forEach((extensionName) =>
            {
                if (this._opsUtil.isOpNameValid(extensionName))
                {
                    if (!publicOnly)
                    {

                        const extDocs = this.getExtensionDoc(extensionName);
                        if (extDocs && extDocs.ops.length > 0)
                        {
                            extensions.push(extDocs);
                            allOpNames = allOpNames.concat(extDocs.ops);
                        }
                    }
                    else if (this._opsUtil.isExtension(extensionName) && this._opsUtil.getCollectionVisibility(extensionName) === this._opsUtil.VISIBILITY_PUBLIC)
                    {

                        const extDocs = this.getExtensionDoc(extensionName);
                        if (extDocs && extDocs.ops.length > 0)
                        {
                            extensions.push(extDocs);
                            allOpNames = allOpNames.concat(extDocs.ops);
                        }
                    }
                }
            });

            if (filterOldVersions || filterDeprecated)
            {
                let opDocs = this._docsUtil.getOpDocsForCollections(allOpNames);
                opDocs = this._opsUtil.addVersionInfoToOps(opDocs);
                if (filterDeprecated) allOpNames = allOpNames.filter((opName) => { return !this._opsUtil.isDeprecated(opName); });
                if (filterOldVersions) allOpNames = allOpNames.filter((opName) =>
                {
                    return !this._opsUtil.isOpOldVersion(opName, opDocs);
                });

                extensions.forEach((extension) =>
                {
                    extension.ops = extension.ops.filter((opName) => { return allOpNames.includes(opName); });
                });
            }
        }

        return extensions;
    }

    /**
     *
     * @param {String} extensionName
     * @param {Boolean} [filterOldVersions]
     * @param {Boolean} [filterDeprecated]
     * @returns
     */
    getExtensionDoc(extensionName, filterOldVersions = false, filterDeprecated = false)
    {
        const extensionOps = this._opsUtil.getCollectionOpNames(extensionName);
        const shortName = this._opsUtil.getExtensionShortName(extensionName);
        return this._getNamespaceDocs(extensionName, shortName, null, extensionOps, filterOldVersions, filterDeprecated);
    }

    /**
     *
     * @param {Function} cb
     * @param {("core"|"users"|"teams"|"extensions"|"patches")[]} scopes
     * @param {Boolean} [clearFiles]
     * @param {Boolean} [haltOnError]
     */
    rebuildOpCaches(cb, scopes = ["core"], clearFiles = false, haltOnError = false)
    {
        // do this in a separate thread to not block the main-loop
        setTimeout(() =>
        {
            const start = Date.now();
            let opCount = 0;
            this._rebuildOpDocCache = true;
            this._deferCacheWrites = true;
            this._deferredCaches = {};

            const coreDocs = this.getOpDocs();
            let docs = [];
            if (scopes.includes("core"))
            {
                docs = coreDocs;
                opCount += coreDocs.length;
                this._log.info("updating", coreDocs.length, "ops in core");
                this.addOpsToLookup(docs, clearFiles, haltOnError);
            }

            let extensionOps = [];
            if (scopes.includes("extensions"))
            {
                extensionOps = this._opsUtil.getAllExtensionOpNames();
                opCount += extensionOps.length;
            }

            let teamOps = [];
            if (scopes.includes("teams"))
            {
                teamOps = this._opsUtil.getAllTeamOpNames();
                opCount += teamOps.length;
            }

            let userOps = [];
            if (scopes.includes("users"))
            {
                userOps = this._opsUtil.getAllUserOpNames();
                opCount += userOps.length;
            }

            let patchOps = [];
            if (scopes.includes("patches"))
            {
                patchOps = this._opsUtil.getAllPatchOpNames();
                opCount += patchOps.length;
            }

            Promise.all([
                this._updateOpCache("extensions", extensionOps),
                this._updateOpCache("teams", teamOps),
                this._updateOpCache("users", userOps),
                this._updateOpCache("patches", patchOps)
            ]).then((collectionDocs) =>
            {
                collectionDocs.forEach((opDocs) =>
                {
                    docs = docs.concat(opDocs);
                });
                const end = Date.now();
                const duration = (end - start);
                this._log.info("updating", opCount, "ops took " + duration / 1000 + "s");
                this.updateOpDocs();

                this._deferCacheWrites = false;
                const caches = Object.keys(this._deferredCaches);
                let pending = caches.length;
                if (pending === 0 && cb) cb(docs);
                caches.forEach((cache) =>
                {
                    const data = this._deferredCaches[cache];
                    delete this._deferredCaches[cache];
                    this._writeCache(cache, data, () =>
                    {
                        pending--;
                        if (pending === 0 && cb) cb(docs);
                    });
                });
            });
        }, 1000);

    }

    /**
     *
     * @param {String} title
     * @param {String[]} opNames
     * @param {Boolean} [clearFiles]
     * @param {Boolean} [haltOnError]
     * @returns {Promise<OpDoc[]>}
     */
    async _updateOpCache(title, opNames, clearFiles = false, haltOnError = false)
    {
        if (opNames.length === 0) return [];
        this._log.info("updating", opNames.length, "ops in", title);
        let docs = [];
        let collections = {};
        opNames.forEach((opName) =>
        {
            if (opName)
            {
                const collection = this._opsUtil.getCollectionName(opName);
                if (!collections.hasOwnProperty(collection)) collections[collection] = [];
                collections[collection].push(opName);
            }
        });

        for (const collection in collections)
        {
            const collectionOpNames = collections[collection];
            docs = docs.concat(this._opsUtil.buildOpDocsForCollection(collection, collectionOpNames, collectionOpNames, false));
        }

        const builtOpNames = this._helperUtil.uniqueArray(docs.map((opDoc) => { return opDoc.name; }));
        opNames.forEach((opName) =>
        {
            if (opName && !builtOpNames.includes(opName)) this._opsUtil.opJsonValid(opName, true);
        });

        // make sure all ops are in lookup table, since we skipped adding individual ones in the line above
        this.addOpsToLookup(docs, clearFiles, haltOnError);
        return docs;
    }

    getOpDocsForCollections(opNames, currentUser)
    {
        let opDocs = [];
        let collections = {};
        opNames.forEach((extOp) =>
        {
            const collection = this._opsUtil.getCollectionName(extOp);
            if (!collections.hasOwnProperty(collection)) collections[collection] = [];
            collections[collection].push(extOp);
        });
        for (let collection in collections)
        {
            const collectionOpName = collections[collection];
            opDocs = opDocs.concat(this.getCollectionOpDocs(collection, currentUser, collectionOpName));
        }
        return opDocs;
    }

    /**
     *
     * @param {String} namespaceName
     * @param {String} shortName
     * @param {Object} team
     * @param {String[]} [opNames]
     * @param {Boolean} [filterOldVersions]
     * @param {Boolean} [filterDeprecated]
     * @returns {import("cables-shared-client").NamespaceDoc}
     */
    _getNamespaceDocs(namespaceName, shortName, team, opNames = [], filterOldVersions = false, filterDeprecated = false)
    {
        if (opNames && (filterOldVersions || filterDeprecated))
        {
            let opDocs = this._docsUtil.getOpDocsForCollections(opNames);
            opDocs = this._opsUtil.addVersionInfoToOps(opDocs);
            if (filterDeprecated) opNames = opNames.filter((opName) => { return !this._opsUtil.isDeprecated(opName); });
            if (filterOldVersions) opNames = opNames.filter((opName) =>
            {
                return !this._opsUtil.isOpOldVersion(opName, opDocs);
            });
        }
        let extDocs = {
            "name": namespaceName,
            "summary": "",
            "shortName": shortName,
            "nameSpace": namespaceName,
            "shortNameDisplay": shortName,
            "numOps": opNames.length,
            "ops": opNames,
            "visibility": null
        };

        if (team)
        {
            extDocs.teamName = team.name;
            extDocs.teamId = team._id;
            extDocs.description = team.description;
            extDocs.teamLink = team.link;
            extDocs.summary = team.summary;
        }

        const extInfo = this._opsUtil.getCollectionDocs(namespaceName);
        extDocs = { ...extDocs, ...extInfo };

        return extDocs;
    }

    getProjectLibs(project)
    {
        if (!project || !project.ops) return [];
        let libs = [];
        let usedOpsNames = {};
        project.ops.forEach((op) =>
        {
            usedOpsNames[op.opId] = this._opsUtil.getOpNameById(op.opId);
        });
        usedOpsNames = Object.values(usedOpsNames);
        for (let i = 0; i < usedOpsNames.length; i++)
        {
            const opName = usedOpsNames[i];
            if (this._opsUtil.isOpNameValid(opName))
            {
                const filename = this._opsUtil.getOpJsonPath(opName);
                try
                {
                    const obj = jsonfile.readFileSync(filename);
                    if (obj.libs)libs = libs.concat(obj.libs);
                }
                catch (ex) { if (fs.existsSync(filename)) this._log.error("could not find/parse opdocs", opName, filename); }
            }
        }
        libs = this._helperUtil.uniqueArray(libs);
        return libs;
    }

    /**
     * @param {String} cache
     * @param {Object} data
     * @param {Function} [cb]
     */
    _writeCache(cache, data, cb = null)
    {
        if (this._deferCacheWrites)
        {
            this._deferredCaches[cache] = data;
            if (cb) cb();
            return;
        }
        switch (cache)
        {
        case this.OP_LOOKUP_CACHE:
            this._storageUtil.writeJsonFileSync(this.opLookupFilename, data);
            break;
        case this.OP_DOCS_CACHE:
            this._storageUtil.writeJsonFileSync(this.opdocsFilename, data);
            break;
        }
        if (cb) cb();
    }

    /**
     *
     * @param {OpDocsCache} data
     */
    setCachedOpDocs(data)
    {
        this.cachedOpDocs = data;
    }

    /**
     *
     * @returns {OpDocsCache|null}
     */
    getCachedOpDocs()
    {
        return this.cachedOpDocs;
    }

    setCachedLookup(data)
    {
        this.cachedLookup = data;
    }

    getCachedLookup()
    {
        return this.cachedLookup;
    }

    /**
     * on live core ops win over team/user/patch/extension ops with the same id, elsewhere this is an error
     * @returns {Boolean}
     */
    preferCoreOpsOnDuplicateId()
    {
        return this._cables.isLive();
    }
}
