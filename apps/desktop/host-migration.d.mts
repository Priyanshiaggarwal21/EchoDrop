export type HostMigrationStage = 'stage-application'|'record-standby'|'cancel-participation'|'record-pin-ack'|'stage-graph'|'verify-pin'|'pause-authority'|'release-authority'|'pause-content'|'release-content'|'list'|'propose'|'sign-acceptance'|'accept'|'cancel'|'reject'|'peer-preauthorize'|'peer-reject'|'record-peer'|'export-state'|'prepare-state-install'|'install-state';
export interface MigrationStageResult {applicationProofs:ApplicationProof[];participantCancellations:string[];authorityFence:null|{transactionId:string;epoch:number;scope:'local-collaboration-services';rollbackResistant:false};standbyProofs:StandbyProof[];standbys:StandbyReceipt[];pinReceipts:MigrationPinAck[];candidatePins:{transactionId:string;fingerprint:string;state:'pending'|'acknowledged'|'cancelled';activeHost:false}[];contentFence:null|{transactionId:string;projectId:string;epoch:number;sequence:number;oldFingerprint:string;state:"paused";at:number;scope:"content-transfers-only";rollbackResistant:false;authorityTransferred:false};policy:'prepare-only/no-authority-change/v1';historyCaptureIncomplete?:boolean;cutoverAvailable:false;authorityTransferred:false;blockers:string[];records:unknown[];installations:{transactionId:string;sourceProjectId:string;destinationProjectId:string;epoch:number;status:'metadata-installed'|'prepared';expiresAt:number;authorityTransferred:false;scope:'display-metadata-only'}[];peerDecisions:unknown[];peerCoverage:string;peerReadiness:{transactionId:string;epoch:number;authorityTransferred:false;peers:{fingerprint:string;state:'revoked'|'inactive'|'pending'|'rejected'|'preauthorized'|'acknowledged';pinChanged:false}[]}[]}

export interface StandbyReceipt {transactionId:string;projectId:string;destinationId:string;epoch:number;packageDigest:string;successorFingerprint:string}

export interface MigrationPinAck {statement:{transactionId:string;projectId:string;epoch:number;offerDigest:string;newFingerprint:string;peerFingerprint:string;nonce:string};successorSignature:string;peerSignature:string}

export interface StandbyProof {receipt:StandbyReceipt;signature:string}
export interface ApplicationProof {receipt:{transactionId:string;projectId:string;destinationId:string;epoch:number;successorFingerprint:string;manifestDigest:string;sealedDigest:string};signature:string}
export interface MigrationSecurityStages {
 'stage-application': [{id:string;host:string;port:number},ApplicationProof];
 'stage-graph': [{id:string;host:string;port:number},StandbyProof];
 'record-standby': [{proof:StandbyProof},MigrationStageResult];
 'verify-pin': [{id:string;host:string;port:number;successorHost:string;successorPort:number},MigrationPinAck];
 'record-pin-ack': [{ack:MigrationPinAck},MigrationStageResult];
 'cancel-participation': [{id:string;epoch:number},MigrationStageResult];
 'pause-authority': [{id:string;epoch:number;baseSequence:number},MigrationStageResult];
 'release-authority': [{id:string;epoch:number;baseSequence:number},MigrationStageResult];
}
