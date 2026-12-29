import SharedUtil from "./shared_util.js";
import { UtilProvider } from "./util_provider.js";

/**
 * @abstract
 */
export default class SharedSubPatchOpUtil extends SharedUtil
{
    get utilName()
    {
        return UtilProvider.SUBPATCH_OP_UTIL;
    }

    getSaveSubPatchOpProblems(opName, subPatch)
    {
        if (!opName) return null;
        if (!subPatch || !subPatch.ops) return null;
        let problem = null;
        for (let i = 0; i < subPatch.ops.length; i++)
        {
            const subPatchOp = subPatch.ops[i];
            const subPatchOpName = this._opsUtil.getOpNameById(subPatchOp.opId);
            const outerNamespace = this._opsUtil.getNamespace(opName);
            const opId = this._opsUtil.getOpIdByObjName(opName);

            const opProblem = {
                "outerNamespace": outerNamespace,
                "outerOpName": opName,
                "outerOpId": opId,
                "innerOpName": subPatchOpName,
                "innerOpId": subPatchOp.opId,
                "innerOpInstanceId": subPatchOp.id,
                "subPatch": subPatch
            };
            const hierarchyProblem = this._opsUtil.getNamespaceHierarchyProblem(opName, subPatchOpName);
            if (hierarchyProblem)
            {
                opProblem.msg = hierarchyProblem;
            }
            if (opProblem.msg)
            {
                problem = opProblem;
                break;
            }
        }
        return problem;
    }

    getOpsUsedInSubPatches(subPatch)
    {
        let opsInSubPatches = [];
        if (!subPatch || !subPatch.ops) return opsInSubPatches;
        const v2Bps = subPatch.ops.filter((op) => { return this._opsUtil.isSubPatchOp(op, true); });
        const lastOpById = {};
        const uniqueIds = [];
        v2Bps.forEach((op) =>
        {
            if (!lastOpById.hasOwnProperty(op.opId)) uniqueIds.push(op.opId);
            lastOpById[op.opId] = op;
        });
        const uniqueOps = uniqueIds.map((opId) => { return lastOpById[opId]; });
        opsInSubPatches = opsInSubPatches.concat(this._getOpsUsedInSubPatch({ "ops": uniqueOps }));
        const seenIds = {};
        opsInSubPatches = opsInSubPatches.filter((op) =>
        {
            if (seenIds[op.opId]) return false;
            seenIds[op.opId] = true;
            return true;
        });
        return opsInSubPatches;
    }

    _getOpsUsedInSubPatch(subPatch, currentOp = null, usedOpsById = {})
    {
        let opsInSubPatch = [];
        if (!subPatch) return [];
        if (subPatch && subPatch.ops) opsInSubPatch = opsInSubPatch.concat(subPatch.ops);

        const subPatchOps = subPatch.ops.filter((op) => { return this._opsUtil.isSubPatchOp(op, true); });

        if (subPatchOps.length > 0)
        {
            // instances of the same subpatch op have the same attachment, read and walk it once
            const visitedOpIds = new Set();
            try
            {
                subPatchOps.forEach((subPatchOp) =>
                {
                    if (visitedOpIds.has(subPatchOp.opId)) return;
                    visitedOpIds.add(subPatchOp.opId);

                    if (!currentOp || (currentOp.opId !== subPatchOp.opId))
                    {
                        let usedOps = usedOpsById[subPatchOp.opId];
                        if (!usedOps)
                        {
                            const attachmentOps = this._opsUtil.getSubPatchOpAttachment(this._opsUtil.getOpNameById(subPatchOp.opId));
                            usedOps = this._getOpsUsedInSubPatch(attachmentOps, subPatchOp, usedOpsById);
                            usedOpsById[subPatchOp.opId] = usedOps;
                        }
                        for (let i = 0; i < usedOps.length; i++) opsInSubPatch.push(usedOps[i]);
                    }
                    else
                    {
                        this._log.warn("skipping recursive subpatches", subPatchOp.opId, currentOp.opId);
                    }
                });
            }
            catch (e)
            {
                this._log.error(e);
            }

            const seenOpIds = new Set();
            opsInSubPatch = opsInSubPatch.filter((op) =>
            {
                if (seenOpIds.has(op.opId)) return false;
                seenOpIds.add(op.opId);
                return true;
            });
        }
        return opsInSubPatch;
    }
}
