'use strict';
// Real Character + WebGL, with controlled lighting/cameras; the stage is not
// a physical phone or a substitute for the actual game-world integration test.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright-core');
const chrome=[process.env.CHROME_BIN,'/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/google-chrome','/tmp/chromium'].find(p=>p&&fs.existsSync(p));
if(!chrome)throw Error('Chromium is required: set CHROME_BIN');
const out=process.env.VISUAL_OUT||'.check/character-visual';fs.mkdirSync(out,{recursive:true});
(async()=>{
  const {createServer}=await import('vite');
  const server=await createServer({configFile:'vite.config.ts',cacheDir:'node_modules/.vite-character-check',
    server:{host:'127.0.0.1',port:0,hmr:false,watch:{ignored:['**']}},logLevel:'error'});
  let browser;
  try {
    await server.listen();
    browser=await chromium.launch({executablePath:chrome,headless:true,args:['--no-sandbox','--use-angle=swiftshader']});
    const page=await browser.newPage({viewport:{width:480,height:560}}),errors=[],blocked=[];
    page.on('pageerror',e=>errors.push(String(e)));
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    const origin=`http://127.0.0.1:${server.httpServer.address().port}`;
    await page.route('**/*',route=>{const u=new URL(route.request().url());if(u.origin!==origin){blocked.push(u.origin);return route.abort();}return route.continue();});
    await page.goto(origin+'/scripts/character-visual-browser/',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>!!window.characterFixture,null,{timeout:45000});
    const render=opts=>page.evaluate(opts=>window.characterFixture.render(opts),opts);
    const initial=await render({gender:'f',hair:'long',close:true});
    assert.deepEqual(initial.canvasSize,[128,128]);
    // 0.6.50 deliberately uses a shaded face texture. Verify that it renders
    // for every skin and lighting condition rather than demanding flat texels.
    for(const gender of ['f','m'])for(const skin of initial.skins)for(const lighting of ['day','back','night']){
      const r=await render({gender,skin,lighting,hair:'short',close:true});
      assert(r.samples.every(sample=>sample && sample[3]===255),`${gender}/${skin}/${lighting}: missing face texture`);
    }
    // Every choice for both genders must render visible hair on the front and
    // back (except deliberate bald), stay in a practical triangle budget, and
    // keep the old style identifier. One mesh per style is checked separately.
    for(const gender of ['f','m'])for(const hair of initial.hairIds)for(const angle of [0,Math.PI]){
      const r=await render({gender,hair,angle,hairColor:gender==='f'?'#8b5a2b':'#4a2f1b'});
      assert.equal(r.look.hair,hair);assert(r.triangles<5000,`${gender}/${hair}: too many triangles ${r.triangles}`);
      const visible=await page.evaluate(()=>window.characterFixture.visibleHairPixels());
      if(hair==='bald')assert.equal(visible,0);
      else assert(visible>100,`${gender}/${hair}/${angle}: hair is not visibly rendered (${visible} pixels)`);
      if(angle===0)await page.screenshot({path:path.join(out,`${gender}-${hair}.png`)});
    }
    // The removed facial-detail fields in old saves must not reintroduce
    // bags, wrinkles, heavy noses or a different head shape. Eye colour and
    // the optional beard are still deliberately selectable.
    const legacy={brows:'angry',browColor:'#000000',nose:'hooked',lips:'wide',lipColor:'#ff0000',
      face:'heart',eyeShape:'sleepy',lashes:'dramatic',marks:'wrinkles',cheeks:'high'};
    for(const gender of ['f','m']) {
      const base=await render({gender,hair:'bald',close:true});
      const oldSave=await render({gender,hair:'bald',close:true,look:legacy});
      assert.equal(oldSave.textureHash,base.textureHash,`${gender}: legacy face fields affect the restored face`);
    }
    for(const [key,choices] of [['eyes',initial.eyes]]){
      const hashes=[];
      for(const value of choices){const r=await render({gender:'m',hair:'bald',close:true,look:{[key]:value}});hashes.push(r.textureHash);}
      assert.equal(new Set(hashes).size,choices.length,`${key}: two choices rendered identically`);
    }
    for(const hair of ['bald','short','long','bun','mohawk']) for(const acc of ['cat_ears','crown','halo','cap','los_cap','phones']) {
      await render({gender:'f',hair,wide:true,look:{acc}});
      const visible=await page.evaluate(()=>window.characterFixture.visiblePixels('character-accessory'));
      assert(visible>15,`${hair}/${acc}: accessory is hidden (${visible} pixels)`);
      if(hair==='long')await page.screenshot({path:path.join(out,`acc-${acc}.png`)});
    }
    // The metallic gold material used elsewhere needs an environment map and
    // used to render almost black on hair. Test actual pixels under stage light.
    for(const color of ['@gold','@rainbow','@neon','@fire']) {
      const r=await render({gender:'f',hair:'long',hairColor:color});
      const visible=await page.evaluate(()=>window.characterFixture.visibleHairPixels());
      assert(visible>100,`${color}: limited hair is not visible`);
      if(color==='@gold') {
        const [red,green,blue]=r.renderedHair;
        assert(red>70 && green>45 && green>blue*1.4,`gold hair looks dark or not golden: ${r.renderedHair}`);
      }
    }
    for(const name of ['character-mask','character-wings']) {
      await render({gender:'f',hair:'long',angle:name==='character-wings'?Math.PI:0,look:{mask:name==='character-mask',wings:name==='character-wings'}});
      const visible=await page.evaluate(name=>window.characterFixture.visiblePixels(name),name);
      assert(visible>50,`${name}: accessory is hidden (${visible} pixels)`);
      await page.screenshot({path:path.join(out,`${name}.png`)});
    }
    const views={
      'female-front':{gender:'f',hair:'long',close:true},'female-profile':{gender:'f',hair:'long',angle:.65,close:true},
      'male-front':{gender:'m',hair:'short',close:true},'male-beard':{gender:'m',hair:'side',look:{beard:'full'},close:true},
      'dark-skin':{gender:'f',skin:'#734320',hair:'bob',close:true},'night':{gender:'f',hair:'long',lighting:'night',close:true},
      'wavy-back':{gender:'f',hair:'wavy',angle:Math.PI},'braid-back':{gender:'f',hair:'braid',angle:Math.PI},
      'rainbow':{gender:'f',hair:'verylong',hairColor:'@rainbow'},'gold':{gender:'f',hair:'long',hairColor:'@gold'},
      'neon':{gender:'f',hair:'long',hairColor:'@neon'},'fire':{gender:'f',hair:'long',hairColor:'@fire'},
      'accessories':{gender:'f',hair:'long',hairColor:'#db2777',look:{acc:'cat_ears',wings:true}},
    };
    for(const [name,opts] of Object.entries(views)){await render(opts);await page.screenshot({path:path.join(out,name+'.png')});}
    const crowd=await page.evaluate(()=>window.characterFixture.crowdStats(48));
    assert(crowd.calls<48*20 && crowd.triangles<48*4000,`crowd render budget: ${JSON.stringify(crowd)}`);
    assert(crowd.hairGeometries<=7,`crowd did not share hairstyle geometry: ${JSON.stringify(crowd)}`);
    assert(crowd.geometriesAfter<=crowd.geometriesBefore+8,`crowd leaked per-character geometry: ${JSON.stringify(crowd)}`);
    assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);
    console.log(`✓ real WebGL: ${initial.hairIds.length} classic styles × both genders/front/back; ${initial.skins.length} skin tones × day/backlight/night; legacy face fields ignored; accessories visible`);
    console.log(`✓ staged crowd ${crowd.count}: ${crowd.calls} draws, ${crowd.triangles} triangles, ${crowd.hairGeometries} shared hair geometries (software WebGL; not device FPS)`);
  } finally {if(browser)await browser.close();await server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
