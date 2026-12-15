import {it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {Script} from 'node:vm';

for(let n=1;n<=12;n++){
  it('renders studio page '+n,()=>{
    const path=resolve('public/studio/'+n+'.html');
    const html=readFileSync(path,'utf8');
    expect(html).toContain('演示数据');
    expect(html).not.toContain('<script>');
    new Script(readFileSync('public/studio/'+n+'.js','utf8'));
    if(process.env.GITHUB_ACTIONS) {
      for(const width of [1440,390]){
        const dom=execFileSync('google-chrome',['--headless','--disable-gpu','--window-size='+width+',900','--dump-dom','file://'+path],{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:60000});
        expect(dom.includes('data-review-ready="yes"')).toBe(true);
      }
    }
  },130000);
}
