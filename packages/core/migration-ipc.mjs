export function runMigrationStage(bridge,projectId,stage,value){
 return bridge.run(projectId,'migration-'+stage,value);
}
