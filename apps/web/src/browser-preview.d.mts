export type PreviewEntries=Map<string,()=>Promise<File>>;
export function selectPreviewFiles(files:File[]):PreviewEntries;
export function authorizePreview(projectId:string,contextId?:string):Promise<void>;
export function renderPreview(entries:PreviewEntries,entry:string,guard:()=>Promise<void>):Promise<{html:string;warnings:string[]}>;
