// node scripts/evaluate-checker.mjs <extracted-takes> [template-output] [report-output] [saved-attempts]
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { frameFeatures, resample } from '../src/checker/features.js'
import { bestMatch } from '../src/checker/compare.js'
import { scorePractice } from '../src/practiceScore.js'

const [, , rawDir, output = 'public/signs/checker', reports = 'docs', attemptsDir] = process.argv
if (!rawDir) throw new Error('Supply the folder produced by extract-checker.py')
const raw = await Promise.all((await readdir(rawDir)).filter(name => name.endsWith('.json')).map(name =>
  readFile(join(rawDir,name),'utf8').then(JSON.parse)))
const signs = [...new Set(raw.map(item=>item.sign))].sort()
const templates = raw.map(take=>({...take, features:resample(take.frames.map(frame=>frameFeatures(frame,take.aspect)),'right',true)}))
if (signs.length !== 15 || signs.some(sign => templates.filter(t => t.sign === sign && t.features).length !== 3)) {
  throw new Error('Each of 15 signs needs three usable takes')
}
const empty = () => Object.fromEntries(signs.map(id=>[id,0]))
const rows = []
const rates = (entries, threshold) => {
  const positive = entries.filter(e=>e.actual===e.target), negative=entries.filter(e=>e.actual!==e.target)
  return {pass:positive.filter(e=>e.score>=threshold).length/positive.length,
    falseAccept:negative.filter(e=>e.score>=threshold).length/negative.length}
}

function baseline(query, reference) {
  let sum=0,count=0,motion=0
  const expected = reference.features[0].length === 2 ? ['left','right'] : ['right']
  const referenceFrames=reference.frames.map(frame=>{
    const out={}
    if (!frame.body) return out
    const [a,b]=frame.body
    const width=Math.hypot(a[0]-b[0],a[1]-b[1])
    for(const side of expected) {
      const hand=frame.hands[side]
      if (!hand || !width) continue
      out[side]=hand.world
      out[side+'Image']=hand.image.map(([x,y,z])=>[(x-(a[0]+b[0])/2)/width,(y-(a[1]+b[1])/2)/width,z])
    }
    return out
  })
  const registry={handsUsed:expected.length===2?'both':'right',fps:1,frames:referenceFrames}
  const object=p=>({x:p[0],y:p[1],z:p[2]})
  for(let i=0;i<query.frames.length;i++){
    const tracks={}, past={}
    for(const [side,hand] of Object.entries(query.frames[i].hands)){
      const label=side==='left'?'Left':'Right'
      tracks[label]={ detected:true,side:label,imageLandmarks:hand.image.map(object),worldLandmarks:hand.world.map(object) }
      const previous=query.frames[Math.max(0,i-3)].hands[side]
      if(previous)past[label]=object(previous.image[0])
    }
    const score=scorePractice(registry,Math.round(i*(referenceFrames.length-1)/Math.max(1,query.frames.length-1)),tracks,past)
    if(score){sum+=score.total;count++;motion+=score.moved}
  }
  return count>=8&&motion>=.08 ? sum/count*100 : 0
}

for(const sample of templates) for(const target of signs){
  const candidates=templates.filter(t=>t.sign===target && t!==sample)
  rows.push({actual:sample.sign,target,take:sample.take,
    score:bestMatch(sample.features,candidates.map(t=>({take:t.take,frames:t.features}))).overall,
    before:Math.max(...candidates.map(candidate=>baseline(sample,candidate)))})
}
const thresholds = {}
for (const sign of signs) {
  const entries=rows.filter(row=>row.target===sign)
  const positive=entries.filter(row=>row.actual===sign)
  const floor=Math.min(...positive.map(row=>row.score))
  // Tightest observed threshold retaining all three held-out positives.
  thresholds[sign]=Math.floor(floor*10)/10
}

function report(title, scoreKey, thresholdFor) {
  const result = signs.map(id=>({sign:id,...rates(rows.filter(row=>row.target===id).map(row=>({...row,score:row[scoreKey]})),thresholdFor(id))}))
  const matrix=Object.fromEntries(signs.map(id=>[id,{...empty(),reject:0}]))
  for (const sample of templates) {
    const choices=rows.filter(row=>row.actual===sample.sign && row.take===sample.take && row[scoreKey]>=thresholdFor(row.target)).sort((a,b)=>b[scoreKey]-a[scoreKey])
    matrix[sample.sign][choices[0]?.target??'reject']++
  }
  const percent = value => (100*value).toFixed(1)+'%'
  const table=(headers,body)=>[headers,headers.map(()=> '---'),...body].map(row=>'| '+row.join(' | ')+' |').join('\n')
  const totals = result.reduce((sum,row)=>[sum[0]+row.pass/result.length,sum[1]+row.falseAccept/result.length],[0,0])
  return [`## ${title}`,`Positive pass rate ${percent(totals[0])}; negative rejection ${percent(1-totals[1])}.`,
    table(['Sign','Pass','False accept','Threshold'],result.map(row=>[row.sign,percent(row.pass),percent(row.falseAccept),thresholdFor(row.sign)])),
    'Confusion matrix. Each row has three held-out takes. Predictions use the highest passing score.',
    table(['Actual',...signs,'Reject'],signs.map(id=>[id,...signs.map(target=>matrix[id][target]),matrix[id].reject]))].join('\n\n')
}

await mkdir(output,{recursive:true})
await mkdir(reports,{recursive:true})
for(const sign of signs) await writeFile(join(output,sign+'.json'),JSON.stringify({threshold:thresholds[sign],
  takes:templates.filter(t=>t.sign===sign).map(t=>({take:t.take,frames:t.features}))})+'\n')
const confusing = rows.filter(row=>row.actual!==row.target&&row.score>=thresholds[row.target])
  .sort((a,b)=>b.score-a.score).slice(0,12)
const comparePair = (a,b) => {
  const matches = templates.filter(t => t.sign === a).map(t => bestMatch(t.features,
    templates.filter(t => t.sign === b).map(t => ({take:t.take,frames:t.features}))))
  const averages = Object.keys(matches[0].scores).map(metric => {
    const mean = matches.reduce((sum,match) => sum + match.scores[metric], 0) / matches.length
    return `${metric} ${mean.toFixed(1)}`
  })
  return `- ${a} → ${b}, mean of the three cross-sign matches out of 100. ${averages.join(', ')}.`
}
let savedAttempts = []
if (attemptsDir) {
  const files = (await readdir(attemptsDir)).filter(name => name.endsWith('.json')).sort()
  savedAttempts = await Promise.all(files.map(async name => {
    const data = JSON.parse(await readFile(join(attemptsDir, name), 'utf8'))
    if (!signs.includes(data.sign) || !Array.isArray(data.frames) || !['left','right'].includes(data.dominant)) {
      throw new Error(`Invalid saved attempt in ${name}`)
    }
    const features = resample(data.frames, data.dominant)
    const match = bestMatch(features, templates.filter(t => t.sign === data.sign)
      .map(t => ({take:t.take,frames:t.features})))
    return `- ${name} · ${data.sign} · ${match?.overall.toFixed(1) ?? 'insufficient tracking'} · ${match && match.overall >= thresholds[data.sign] ? 'pass' : 'reject'}`
  }))
}
const document=['# INCLUDE checker evaluation',
  '45 takes across 15 signs. Each positive excludes the take being scored. Every take is also compared against the 14 other signs. Thresholds were selected using these same held-out scores, so results describe this dataset and are not a separate validation run. The baseline replays the previous scoring rules over normalized video time.',
  report('Before — webcam scorer','before',()=>73),
  report('After — whole-attempt DTW','score',id=>thresholds[id]),
  '## Highest-scoring false accepts',...confusing.map(row=>`- ${row.actual} → ${row.target} (take ${row.take}, ${row.score.toFixed(1)})`),
  '## What separates nearby signs',
  ...[['good','bad'],['bad','good'],['sad','sick'],['sick','sad'],['father','friend'],['family','father']].map(pair => comparePair(...pair)),
  ...(attemptsDir ? ['## Saved attempts scored against the fixed templates', ...savedAttempts] : []),
].join('\n\n')
await writeFile(join(reports,'checker-evaluation.md'),document+'\n')
console.log(document)
