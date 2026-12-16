import './domstub';
import React from 'react';
import TestRenderer,{act} from 'react-test-renderer';
import {strict as assert} from 'node:assert';
import {CharacterEditor} from '../src/ui/CharacterEditor';
import {GamePanel} from '../src/ui/Panels';
import {defaultLook, EYE_COLORS, HAIR_STYLES, type Look} from '../src/game/data';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
Object.assign(window,{addEventListener(){},removeEventListener(){}});
Object.assign(document,{addEventListener(){},removeEventListener(){}});
const text=(n:any):string=>typeof n==='string'||typeof n==='number'?String(n):Array.isArray(n)?n.map(text).join(' '):n?.children?text(n.children):'';
(async()=>{
  let view!:TestRenderer.ReactTestRenderer,preview!:Look,finished!:Look;
  const state:any={look:{...defaultLook('m'),face:'heart',marks:'wrinkles'},limited:['la_cat_ears'],money:20000};
  const g:any={getState:()=>state,previewLook:(l:Look)=>{preview={...l};},finishEditor:(l:Look)=>{finished={...l};},
    revertLook(){},closePanel(){},buyLook:(l:Look)=>{finished={...l};return true;},editorYaw:0};
  const button=(label:string)=>{
    const found=view.root.findAllByType('button').find(b=>text(b.children).replace(/\s+/g,' ').trim()===label);
    assert(found,`missing button ${label}`);return found;
  };
  const click=async(label:string)=>{await act(async()=>button(label).props.onClick());};
  const headings=()=>view.root.findAllByType('h4').map(h=>text(h.children));
  const checkFace=()=>{
    assert(headings().includes('Цвет глаз'));
    for(const old of ['Черты лица','Форма лица','Скулы','Форма глаз','Ресницы','Особые приметы','Брови','Цвет бровей','Нос','Губы','Цвет губ'])
      assert(!headings().includes(old),`${old} remains in the UI`);
  };
  await act(async()=>{view=TestRenderer.create(<CharacterEditor g={g} fresh={false}/>);});
  await click('Лицо');checkFace();assert(headings().includes('Щетина и борода'));
  await act(async()=>view.root.findByProps({'aria-label':EYE_COLORS[1]}).props.onClick());
  await click('Щетина');assert.equal(preview.eyes,EYE_COLORS[1]);assert.equal(preview.beard,'stubble');
  await click('Волосы');for(const style of HAIR_STYLES)assert(button(style.name));
  await click('Коса');assert.equal(preview.hair,'braid');
  await click('💎');await click('🐱 Кошачьи ушки');assert.equal(preview.acc,'cat_ears');
  await click('✔ Готово');assert.equal(finished.hair,'braid');assert.equal(finished.acc,'cat_ears');
  // Keeping legacy keys in an old save avoids destructive data migration;
  // the renderer ignores them and randomization no longer generates them.
  await click('🎲 Случайно');assert.equal(preview.face,'heart');assert.equal(preview.marks,'wrinkles');
  await act(async()=>view.unmount());
  state.look=defaultLook('f');
  await act(async()=>{view=TestRenderer.create(<CharacterEditor g={g} fresh={true}/>);});
  await click('Лицо');checkFace();assert(!headings().includes('Щетина и борода'));
  await click('🎲 Случайно');
  for(const key of ['face','eyeShape','lashes','marks','cheeks','brows','nose','lips','lipColor']) assert.equal((preview as any)[key],undefined,`${key} generated again`);
  await act(async()=>view.unmount());

  // The same removed controls used to appear separately in the barber and
  // clothes shops; exercise their real React panel rather than just the editor.
  state.look=defaultLook('m');
  for(const type of ['barber','clothes'] as const) {
    await act(async()=>{view=TestRenderer.create(<GamePanel g={g} panel={{type}} close={()=>{}}/>);});
    await click('🙂 Лицо');checkFace();assert(headings().includes('Щетина и борода'));
    assert.equal(view.root.findByProps({'aria-label':EYE_COLORS[0]}).props.className,'on');
    assert.equal(button('Нет').props.className,'on');
    await act(async()=>view.root.findByProps({'aria-label':EYE_COLORS[2]}).props.onClick());
    await click('Борода');await click('Применить');
    assert.equal(finished.eyes,EYE_COLORS[2]);assert.equal(finished.beard,'full');
    await act(async()=>view.unmount());
  }
  console.log('✓ editor, barber and clothes shop: retired face controls removed; eyes, beard, hair and limited accessory remain usable');
})().catch(e=>{console.error(e);process.exitCode=1;});
