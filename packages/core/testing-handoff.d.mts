export type TestingHandoffAction='offer'|'accept'|'decline'|'cancel';
export interface TestingHandoffReceipt {
 id:string;fromId:string;toId:string;requesterId:string;authorityRevision:string;offeredVersion:number;
 createdAt:number;expiresAt:number;status:'pending'|'accepted'|'declined'|'cancelled'|'expired'|'stale'|'revoked';decidedAt?:number;decidedBy?:string;
}
export function validateTestingHandoffs(record:unknown):void;
