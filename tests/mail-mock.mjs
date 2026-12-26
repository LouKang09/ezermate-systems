// Only for local tests. Intercept every outbound request.
import assert from 'node:assert/strict';
import {appendFileSync} from 'node:fs';
assert.match(process.env.POS_PUBLIC_ORIGIN,/^http:\/\/localhost:\d+$/);
assert.equal(new URL(process.env.POS_DATABASE_URL).hostname,'127.0.0.1');
process.env.RESEND_API_KEY='local-test';
globalThis.fetch=async(url,opts)=>{
 assert.equal(url,'https://api.resend.com/emails');
 appendFileSync(process.env.DATA_DIR+'/outbox',opts.body+'\n',{mode:0o600});
 return Response.json({ok:true});
};
