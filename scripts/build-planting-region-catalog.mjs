// Rebuild only from explicitly downloaded, attributed source files. See public/planting-regions/SOURCES.md.
import fs from 'node:fs';
import path from 'node:path';
const input=process.argv[2];
if(!input) throw Error('Usage: node scripts/build-planting-region-catalog.mjs <source directory>');
const read=n=>fs.readFileSync(path.join(input,n),'utf8');
const json=n=>JSON.parse(read(n).replace(/^\uFEFF/,''));
const output=path.resolve('public/planting-regions');
fs.mkdirSync(output,{recursive:true});
const write=(name,value)=>fs.writeFileSync(path.join(output,name),JSON.stringify(value)+'\n');
const countries=Object.fromEntries(read('countryInfo.txt').split(/\r?\n/).filter(l=>/^[A-Z]{2}\t/.test(l)).map(l=>{const p=l.split('\t');return [p[0],p[4]]}));
const admin=new Map(read('admin1CodesASCII.txt').split(/\r?\n/).filter(Boolean).map(l=>{const p=l.split('\t');return [p[0],p[1]]}));
const countriesWithAdmin=new Set([...admin.keys()].map(key=>key.split('.')[0]));
const world={};
for(const [key,name] of admin){const [country]=key.split('.');if(!countries[country]||country==='CN')continue;(world[country]??={})[name]??=new Set()}
for(const l of read('cities500.txt').split(/\r?\n/)){
  const p=l.split('\t'), country=p[8],city=p[1];
  if(!countries[country]||country==='CN'||!city||city.length>80)continue;
  const regions=world[country]??={};
  const state=admin.get(`${country}.${p[10]}`) || (!countriesWithAdmin.has(country)?countries[country]:null);
  if(state) (regions[state]??=new Set()).add(city);
}
// A city-state is represented by the same real place at the required levels.
world.SG={Singapore:new Set(['Singapore'])};
const worldOutput=Object.fromEntries(Object.entries(world).map(([country,regions])=>[country,Object.fromEntries(Object.entries(regions).filter(([,cities])=>cities.size).map(([region,cities])=>[region,[...cities].sort((a,b)=>a.localeCompare(b))]))]).filter(([,regions])=>Object.keys(regions).length));
const china={};
const municipality=new Set(['北京市','天津市','上海市','重庆市']);
for(const province of json('pca-code.json')){
  const cities={};
  if(municipality.has(province.name)) cities[province.name]=province.children.flatMap(c=>c.children??[]).map(d=>d.name);
  else for(const city of province.children??[]){
    if(/直辖县级/.test(city.name)){for(const d of city.children??[])cities[d.name]=[];}
    else cities[city.name]=(city.children??[]).map(d=>d.name);
  }
  china[province.name]=cities;
}
for(const [province,cities] of Object.entries(json('HK-MO-TW.json'))){
  china[province]=province.startsWith('香港')?{'香港':Object.values(cities).flat()}:province.startsWith('澳门')?{'澳门':Object.values(cities).flat()}:cities;
}
write('china.json',china);write('world.json',worldOutput);write('countries.json',countries);
console.log(`China regions ${Object.keys(china).length}; worldwide country/region codes ${Object.keys(countries).length}; countries with populated-place options ${Object.keys(worldOutput).length}; world places ${Object.values(worldOutput).flatMap(c=>Object.values(c)).reduce((a,c)=>a+c.length,0)}`);
