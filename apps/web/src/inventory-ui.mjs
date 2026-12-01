import {validateInventoryView, INVENTORY_TTL} from '../../../packages/core/dependency-inventory.mjs';
import {activeDependencies, supportedDependency, settlementState, SETTLEMENT_POLICY, OFFLINE_SETTLEMENT_POLICY, validateSettlementRequest} from '../../../packages/core/dependency-settlement.mjs';

// Presentation only. The host independently validates authority and storage on every request.
export function inventoryPresentation(view, target, now = Date.now()) {
  validateInventoryView(view, target);
  const observations = activeDependencies(view.dependencies ?? []).map(observation => {
    const device = view.devices.find(d => d.fingerprint === observation.sourceFingerprint);
    const report = device?.report;
    const fresh = report && now >= Date.parse(report.generatedAt) && now - Date.parse(report.generatedAt) < INVENTORY_TTL;
    const state = settlementState(observation);
    const supported = supportedDependency(observation);
    const canVerify = Boolean(supported && state !== 'SETTLED' && fresh && report.authorityRevision === observation.authorityRevision);
    const canVerifyHistorical=Boolean(target.mode==='local'&&supported&&state!=='SETTLED'&&device?.status==='STALE');
    return {observation, state, supported, canVerify,canVerifyHistorical};
  });
  return {view, observations};
}

export function settlementOperation(view, target, observationId, id, now = Date.now(),historical=false) {
  const row = inventoryPresentation(view, target, now).observations.find(row => row.observation.id === observationId);
  if (!(historical?row?.canVerifyHistorical:row?.canVerify)) throw Error('Refresh fresh authorized evidence before requesting verification.');
  const o = row.observation;
  return validateSettlementRequest({id, observationId:o.id, observationDigest:o.digest, sourceFingerprint:o.sourceFingerprint, authorityRevision:o.authorityRevision, policyVersion:historical?OFFLINE_SETTLEMENT_POLICY:SETTLEMENT_POLICY});
}
