import test from 'node:test';
import assert from 'node:assert/strict';
import {browserPreviewAccess} from './preview-access.mjs';
const grant={url:'http://localhost:4351/p/'+'a'.repeat(64)+'/',expiresAt:100000};
const options={hostname:'localhost',port:4351,entry:'active project.html',now:1000};
test('preview access preserves the bound active entry and exact service address',()=>{assert.equal(browserPreviewAccess(grant,options).url,grant.url+'active%20project.html');});
test('preview access rejects expired grants, wrong ports, credentials and unsafe entry paths',()=>{
 for(const value of [{...grant,expiresAt:0},{...grant,expiresAt:Infinity},{...grant,url:grant.url.replace('4351','4352')},{...grant,url:grant.url.replace('localhost','user@localhost')},{...grant,url:grant.url+'?token=other'}])assert.throws(()=>browserPreviewAccess(value,options));
 for(const entry of ['../index.html','.private.html','nested/index.html','index.js'])assert.throws(()=>browserPreviewAccess(grant,{...options,entry}));
 assert.throws(()=>browserPreviewAccess(grant,{...options,port:undefined}));
});
