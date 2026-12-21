"""Generate the current explanatory graphics; never overwrite dated captures."""
from pathlib import Path
from html import escape
import argparse
import hashlib
import json
import runpy
import textwrap
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'docs/media/engineering-visuals-2026-12-21'
legacy = runpy.run_path(str(ROOT / 'scripts/build-guide-graphics.py'))
GUIDES = dict(legacy['GUIDES'])
GUIDES['training'] = ('TRAIN / CALIBRATION AND VALIDATION', 'Tune a view. Check fresh footage.', 'Rule thresholds change; detector weights do not.', [
 ('Calibrate', 'Record the guided prompts', 'Confirm what was in view', 'Pool compatible sessions', 'camera'),
 ('Validate', 'Use fresh confirmed footage', 'Compare current and trial rules', 'Inspect earlier-session regressions', 'screen'),
 ('Apply deliberately', 'Save only a checked improvement', 'Create a new tuned rule set', 'Keep evidence and original rules', 'check')])
GUIDES['science'] = ('FACILITY / MEASURED REFERENCES', 'Pixels, planes and explicit limits', 'A planar calibration does not reconstruct an entire scene in 3D.', [
 ('Inspect image quality', 'Freeze an explicit local frame', 'Compare exposure and detail', 'Preserve the original recording', 'camera'),
 ('Enter plane references', 'Use measured ground markers', 'Check independent reference points', 'Inspect residuals and units', 'building'),
 ('Bound the query', 'Keep queries inside references', 'Withhold unsupported results', 'Export the plan deliberately', 'check')])
GUIDES.update({
 'motion': ('MOTION LAB / SOURCE-IMAGE GEOMETRY', 'Follow the movement. Keep the gaps.', 'Twelve joint paths and sparse flow describe image motion, not identity.', [
 ('Match the source', 'Open the exact original clip', 'Use authorized single-person data', 'Inspect timing and missing points', 'play'),
 ('Select a range', 'Mark inclusive start and end', 'Choose a joint and keep reference', 'Never connect across missing joints', 'screen'),
 ('Compare and export', 'Inspect coverage, path and speed', 'Speed requires checked timing', 'Export with source provenance', 'folder')]),
 'body': ('BODY MEASUREMENTS / EXPLICIT OPT-IN', 'Angles with visible uncertainty', 'Projected elbow and knee angles are not clinical range of motion.', [
 ('Show measurements', 'Use a consenting subject', 'Reveal the optional body panel', 'Reuse existing local pose points', 'check'),
 ('Inspect both sides', 'Read usable samples and angles', 'Compare same-sample left / right', 'Short segments remain unknown', 'screen'),
 ('Keep context', 'Compare selected and reference', 'Export the unsigned JSON report', 'Keep body measurements private', 'folder')]),
 'backup': ('OEM DVR / PRESERVE THE ORIGINAL', 'Copy finished files. Verify. Review.', 'The existing DVR keeps recording; Intelligent DVR uses a separate copy.', [
 ('Choose approved folders', 'Select finished recording exports', 'Set a separate backup destination', 'Preserve credentials and originals', 'folder'),
 ('Verify the copy', 'Copy complete source bytes', 'Keep private receipt and index', 'No automatic backup deletion', 'check'),
 ('Analyze explicitly', 'Choose eligible copied footage', 'Run bounded local analysis', 'Review before Events handoff', 'screen')]),
 'review': ('EVENTS / HUMAN DECISION', 'Evidence first. Decision second.', 'An observation is a review candidate, not a conclusion about a person.', [
 ('Inspect the source', 'Open matched recording evidence', 'Check sample and coverage limits', 'Keep original context visible', 'play'),
 ('Record the decision', 'Confirm or dismiss deliberately', 'Add a concise review note', 'Retain uncertainty and provenance', 'check'),
 ('Export what matters', 'Save decisions and result pair', 'Browser stills are separate data', 'Preserve files before migration', 'folder')])})

def build(name,args):
    eyebrow,title,subtitle,cards=args
    desc=subtitle+' '+' '.join(c[0]+': '+'; '.join(c[1:4])+'.' for c in cards)
    parts=[f'<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="760" viewBox="0 0 1280 760" role="img" aria-labelledby="title desc"><title id="title">{escape(title)}</title><desc id="desc">{escape(desc)}</desc>',
      '<defs><linearGradient id="background" x2="1" y2="1"><stop stop-color="#071421"/><stop offset="1" stop-color="#102b3b"/></linearGradient><linearGradient id="card" x2="0" y2="1"><stop stop-color="#183544"/><stop offset="1" stop-color="#0c202f"/></linearGradient><radialGradient id="halo"><stop stop-color="#44d7c3" stop-opacity=".16"/><stop offset="1" stop-color="#44d7c3" stop-opacity="0"/></radialGradient></defs>',
      '<style>.panel{animation:arrive .6s ease-out 1}@keyframes arrive{from{opacity:.55}to{opacity:1}}@media(prefers-reduced-motion:reduce){.panel{animation:none}}</style>',
      '<rect width="1280" height="760" rx="28" fill="url(#background)"/><circle cx="1130" cy="40" r="300" fill="url(#halo)"/>',
      '<path d="M1040 0V180M1120 0V180M1200 0V180M1000 40H1280M1000 100H1280M1000 160H1280" stroke="#8cbac8" opacity=".08"/>',
      f'<text x="48" y="55" fill="#78ead7" font-family="Arial,sans-serif" font-size="16" font-weight="700" letter-spacing="2">{escape(eyebrow)}</text>',
      f'<text x="48" y="112" fill="#f2f8fc" font-family="Arial,sans-serif" font-size="38" font-weight="700">{escape(title)}</text>',
      f'<text x="48" y="155" fill="#bccedb" font-family="Arial,sans-serif" font-size="21">{escape(subtitle)}</text>']
    for i,(heading,*rest) in enumerate(cards):
        x=48+400*i; color=['#78ead7','#91c9ff','#ffd07b'][i]
        parts.extend([f'<g class="panel"><rect x="{x}" y="204" width="384" height="445" rx="22" fill="url(#card)" stroke="#426071"/>',
          f'<path d="M{x+22} 205H{x+362}" stroke="{color}" stroke-width="3"/>',
          f'<text x="{x+24}" y="244" fill="{color}" font-family="Arial,sans-serif" font-size="18" font-weight="700">0{i+1}</text>',
          f'<circle cx="{x+192}" cy="340" r="82" fill="{color}" opacity=".04"/><circle cx="{x+192}" cy="340" r="76" fill="none" stroke="{color}" opacity=".14"/>',
          legacy['icon'](rest[3],x+192,330,color)])
        for line_no,line in enumerate(textwrap.wrap(heading,26)):
            parts.append(f'<text x="{x+24}" y="{443+line_no*28}" fill="#f2f8fc" font-family="Arial,sans-serif" font-size="25" font-weight="700">{escape(line)}</text>')
        y=492
        for text in rest[:3]:
            for line in textwrap.wrap(text,33):
                parts.append(f'<text x="{x+24}" y="{y}" fill="#c4d4e0" font-family="Arial,sans-serif" font-size="18">{escape(line)}</text>')
                y+=25
            y+=8
        assert y<645,(name,heading,y)
        parts.append('</g>')
    parts += ['<path d="M48 684H1232" stroke="#385769"/>',
      '<text x="48" y="716" fill="#a7c1d1" font-family="Arial,sans-serif" font-size="16">INTELLIGENT DVR · WORKFLOW ILLUSTRATION · NOT AN APPLICATION SCREENSHOT</text>',
      '<text x="48" y="741" fill="#82a4b9" font-family="Arial,sans-serif" font-size="14">Explicit actions · Local review · No real footage or measured performance depicted</text></svg>']
    return '\n'.join(parts)+'\n'

def generated():
    files={name+'.svg':build(name,args).encode() for name,args in GUIDES.items()}
    manifest={'schema':'intelligent-dvr.current-graphics.v1','date':'2026-12-21',
      'kind':'original-schematic-svg','realCameraFootage':False,
      'source':'scripts/build-current-graphics.py','assets':[
       {'path':'docs/media/engineering-visuals-2026-12-21/'+name,'bytes':len(raw),
        'sha256':hashlib.sha256(raw).hexdigest(),'width':1280,'height':760} for name,raw in sorted(files.items())]}
    files['manifest.json']=(json.dumps(manifest,indent=2)+'\n').encode()
    return files

def check():
    files=generated()
    for name,raw in files.items():
        if not (OUT/name).is_file() or (OUT/name).read_bytes()!=raw:
            raise ValueError('Current graphic drift: '+name)
        if name.endswith('.svg'):
            root=ElementTree.fromstring(raw)
            for e in root.iter():
                if e.tag.rsplit('}',1)[-1] in ('script','foreignObject','image','use') or any(k.startswith('on') or k.endswith('href') for k in e.attrib):
                    raise ValueError('Unexpected active/external SVG content: '+name)
            if len(raw)>16000: raise ValueError('Graphic exceeds 16 KB: '+name)
    return len(GUIDES)

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--check',action='store_true');a=p.parse_args()
    if not a.check:
        OUT.mkdir(parents=True,exist_ok=True)
        for name,raw in generated().items():(OUT/name).write_bytes(raw)
    print(f'Checked {check()} current workflow graphics.')
