import {beforeAll,afterAll,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {Script} from 'node:vm';
import {chromium} from 'playwright-core';

let browser;
const server = createServer((req,res) => {
  if (!/^\/(?:[1-9]|1[0-2]|review)\.(html|js)$/.test(req.url)) {
    res.writeHead(404).end();
    return;
  }
  res.setHeader('Content-Type',req.url.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8');
  try { res.end(readFileSync('00_PROJECT/studio-archive'+req.url)); }
  catch { res.writeHead(404).end(); }
});

beforeAll(async () => {
  if (!process.env.GITHUB_ACTIONS && !process.env.CHROME_BIN) return;
  await new Promise((ok,fail) => {
    server.once('error',fail);
    server.listen(0,'127.0.0.1',ok);
  });
  browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
    chromiumSandbox: true
  });
},60000);
afterAll(async () => {
  await browser?.close();
  if (server.listening) server.close();
});

for (let n=1;n<=12;n++) {
  it('renders studio page '+n,async ()=>{
    const html=readFileSync('00_PROJECT/studio-archive/'+n+'.html','utf8');
    expect(html).toContain('演示数据');
    expect(html).not.toContain('<script>');
    new Script(readFileSync('00_PROJECT/studio-archive/'+n+'.js','utf8'));
    if (!browser) return;
    for (const width of [1440,390]) {
      const page=await browser.newPage({viewport:{width,height:900}});
      const errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      try {
        await page.goto('http://127.0.0.1:'+server.address().port+'/'+n+'.html',{waitUntil:'domcontentloaded'});
        await page.locator('[data-review-ready=yes]').waitFor({state:'attached',timeout:15000});
        expect(await page.locator('#reviewpage').inputValue()).toBe(String(n));
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }
  },130000);
}
