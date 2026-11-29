"""Extract raw camera-space landmarks from all three INCLUDE takes per sign."""
import argparse
from concurrent.futures import ProcessPoolExecutor
import json
import re
from pathlib import Path
import cv2
from runpy import run_path

scan = run_path(str(Path(__file__).with_name("prepare-signs.py")))["scan"]

def extract(job):
    sign, take, path, models, out = job
    cv2.setNumThreads(1)
    width, height, _, _, frames = scan(path, models, stride=2)
    def point(p):
        return [round(p.x, 6), round(p.y, 6), round(p.z, 6)]
    sequence = []
    for t, hands, pose in frames:
        body = pose.pose_landmarks[0] if pose.pose_landmarks else None
        pose_world = pose.pose_world_landmarks[0] if pose.pose_world_landmarks else None
        row = {'t': t, 'hands': {}, 'body': [point(body[i]) for i in (11,12,23,24,0,15,16)] if body else None,
               'bodyWorld': [point(pose_world[i]) for i in (11,12,23,24,0,15,16)] if pose_world else None}
        for label, image, world in zip(hands.handedness, hands.hand_landmarks, hands.hand_world_landmarks):
            side = label[0].category_name.lower()
            if side in row['hands']:
                side = 'left' if side == 'right' else 'right'
            row['hands'][side] = {'image': [point(p) for p in image], 'world': [point(p) for p in world]}
        sequence.append(row)
    (out / f'{sign}-{take}.json').write_text(json.dumps({'sign': sign, 'take': take, 'aspect': width / height,
                                                         'frames': sequence}, separators=(',', ':')))
    print(sign, take, len(sequence), flush=True)

if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    for name in ('source', 'models', 'output'):
        p.add_argument(name, type=Path)
    p.add_argument('--sign', action='append', help='Extract only selected sign IDs')
    p.add_argument('--workers', type=int, default=4)
    args = p.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    pattern = r'^\| (.+?) \| (\d+) \| `([a-z_]+)/([^`]+)`'
    records = re.findall(pattern, (args.source / 'SOURCES.md').read_text(), re.MULTILINE)
    if len(records) != 45:
        raise ValueError('Expected 45 INCLUDE takes')
    if args.sign:
        records = [record for record in records if record[2] in args.sign]
    with ProcessPoolExecutor(args.workers) as pool:
        list(pool.map(extract, [(sign,take,args.source / sign / file,args.models,args.output)
                                for _,take,sign,file in records]))
