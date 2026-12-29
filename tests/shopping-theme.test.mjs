import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
test('illustration is decorative and metadata remains canonical',()=>{
 const h=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 assert.match(h,/<svg class="hero-forest"[^>]*aria-hidden="true"[^>]*focusable="false"/);
 assert.match(h,/<link rel="canonical" href="https:\/\/shopping\.weiweipaigu\.com\/"\s*\/>/);
 assert.match(h,/id="currentList"/);
 assert.match(h,/id="pastList"/);
 assert.match(h,/<meta name="robots" content="index, follow"\s*\/>/);
});

test('shared shell is opt-in and content and operational scripts are unchanged',()=>{
 const h=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 assert.match(h, /data-ww-theme-page/);
 assert.match(h, /data-ww-page="shopping"/);
 assert.match(h, /shared\/brand-v1\.css/);
 assert.match(h, /shared\/brand-v1\.js/);
 assert.doesNotMatch(h, /<script src="\.\/shopping-theme\.js/);
 const hash=s=>createHash('sha256').update(s).digest('hex');
 assert.equal(hash(h.match(/<header class="hero">[\s\S]*?(?=<footer)/)[0]),'375e5ca8e80cb8a5bae79ab3d52eebd9ac2996c3e218410a625fa1f4243096f7');
 assert.equal(hash([...h.matchAll(/<script(?: [^>]*?)?>([\s\S]*?)<\/script>/g)].map(x=>x[1]).filter(x=>x.trim()).join('\n')),'c6ec6a2d3073aac1b28cf3d201f492fd2e8ac8a0f011718e60f021705468b0ae');
});
