"""Prepare INCLUDE takes with MediaPipe Tasks, OpenCV and FFmpeg.

Run with a source folder containing SOURCES.md, a folder containing hand.task
and pose.task, and an optional JSON object mapping sign IDs to take numbers.
The output format uses a single 30 fps video timeline with MediaPipe image and
world landmarks. Missing detections are represented by null.
"""
import argparse
from concurrent.futures import ProcessPoolExecutor
import json
import math
from pathlib import Path
import re
import shutil
import subprocess

import cv2
import mediapipe as mp
import numpy as np

FPS = 30
PADDING = 0.3
OUTPUT = Path(__file__).resolve().parents[1] / 'public' / 'signs'

def detectors(models):
    tasks = mp.tasks.vision
    base = mp.tasks.BaseOptions
    mode = tasks.RunningMode.VIDEO
    return (
        tasks.HandLandmarker.create_from_options(tasks.HandLandmarkerOptions(
            base_options=base(model_asset_path=str(models / 'hand.task')),
            running_mode=mode, num_hands=2, min_hand_detection_confidence=.36,
            min_hand_presence_confidence=.40, min_tracking_confidence=.40)),
        tasks.PoseLandmarker.create_from_options(tasks.PoseLandmarkerOptions(
            base_options=base(model_asset_path=str(models / 'pose.task')), running_mode=mode)),
    )

def scan(path, models, stride=1):
    capture = cv2.VideoCapture(str(path))
    fps = capture.get(cv2.CAP_PROP_FPS)
    width = int(capture.get(cv2.CAP_PROP_FRAME_WIDTH))
    height = int(capture.get(cv2.CAP_PROP_FRAME_HEIGHT))
    if not fps or not width or not height:
        raise ValueError(f'Cannot read video: {path}')
    hands, pose = detectors(models)
    frames = []
    index = -1
    with hands, pose:
        while capture.grab():
            index += 1
            if index % stride:
                continue
            ok, frame = capture.retrieve()
            if not ok:
                raise ValueError(f'Cannot decode frame {index} of {path}')
            if width > 768:
                frame = cv2.resize(frame, (768, round(height * 768 / width)), interpolation=cv2.INTER_AREA)
            image = mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
            timestamp = round(index * 1000 / fps)
            frames.append((timestamp, hands.detect_for_video(image, timestamp), pose.detect_for_video(image, timestamp)))
    capture.release()
    return width, height, fps, (index + 1) / fps, frames

def analyze(path, models):
    w, h, fps, duration, frames = scan(path, models, stride=2)
    activity, bounds, previous = [], [], {}
    last_wrists = None
    hand_frames, both_frames, pose_frames = 0, 0, 0
    face_angles = []
    for t, hands, poses in frames:
        now = {}
        if hands.hand_landmarks:
            hand_frames += 1
        both_frames += len(hands.hand_landmarks) == 2
        for landmarks, handedness in zip(hands.hand_landmarks, hands.handedness):
            pts = np.array([(point.x, point.y) for point in landmarks])
            bounds.extend(pts)
            now[handedness[0].category_name] = pts
        wrists = None
        if poses.pose_landmarks:
            pose_frames += 1
            pose = poses.pose_landmarks[0]
            left, right = pose[11], pose[12]
            if min(pose[i].visibility for i in (11, 12, 15, 16)) > .55:
                origin = np.array([(left.x + right.x) / 2, (left.y + right.y) / 2])
                wrists = np.array([(pose[i].x, pose[i].y) for i in (15, 16)]) - origin
            span = math.hypot(left.x - right.x, left.y - right.y)
            if span > .03:
                face_angles.append(abs(left.z - right.z) / span)
            # Ears, eyes, shoulders, elbows and wrists protect framing even
            # when a hand is occluded and the hand detector misses it.
            bounds.extend((pose[i].x, pose[i].y) for i in (0, 2, 5, 7, 8, 11, 12, 13, 14, 15, 16)
                          if pose[i].visibility > .65)
            bounds.extend((pose[i].x, pose[i].y - .11) for i in (7, 8) if pose[i].visibility > .65)
        movement = max((np.mean(np.linalg.norm(pts - previous[label], axis=1))
                        for label, pts in now.items() if label in previous), default=0)
        if wrists is not None and last_wrists is not None:
            movement = max(movement, np.linalg.norm(wrists - last_wrists, axis=1).max() * .88)
        last_wrists = wrists
        activity.append((t / 1000, movement))
        previous = now

    values = [score for _, score in activity]
    threshold = max(.013, min(.035, np.percentile(values, 86) * .30))
    active = [t for i, (t, move) in enumerate(activity) if move >= threshold
              and sum(v >= threshold for v in values[max(0, i - 2):i + 3]) >= 2]
    # If tracking does not find a reliable movement interval, retain the take.
    start = max(0, active[0] - PADDING - 2 / fps) if active else 0
    end = min(duration, active[-1] + PADDING) if active else duration
    if end - start < .8:
        start, end = 0, duration
    if not bounds:
        raise ValueError(f'Cannot find safe framing for {path}')
    low = np.min(bounds, axis=0) * [w, h] - [w * .048, h * .055]
    high = np.max(bounds, axis=0) * [w, h] + [w * .048, h * .095]
    low = np.clip(low, [0, 0], [w, h])
    high = np.clip(high, [0, 0], [w, h])
    cx, cy = (low + high) / 2
    # Match the tutorial player aspect when possible while preserving every
    # observed extremity. Shift inside the original frame rather than pad.
    cw = min(w, max(high[0] - low[0], (high[1] - low[1]) * 1.25))
    ch = min(h, max(high[1] - low[1], cw / 1.55))
    cw, ch = min(w, 2 * math.ceil(cw / 2)), min(h, 2 * math.ceil(ch / 2))
    x = int(np.clip(cx - cw / 2, 0, w - cw)) // 2 * 2
    y = int(np.clip(cy - ch / 2, 0, h - ch)) // 2 * 2
    return {'crop': [cw, ch, x, y], 'start': start, 'end': end,
            'handCoverage': hand_frames / len(frames), 'bothCoverage': both_frames / len(frames),
            'frontality': float(np.median(face_angles)) if face_angles else 1, 'poseCoverage': pose_frames / len(frames),
            'area': cw * ch / (w * h), 'duration': duration}

POSE_JOINTS = {
    'nose': 0, 'leftShoulder': 11, 'rightShoulder': 12,
    'leftElbow': 13, 'rightElbow': 14, 'leftWrist': 15, 'rightWrist': 16,
    'leftHip': 23, 'rightHip': 24,
}

def points(landmarks):
    return np.array([[point.x, point.y, point.z] for point in landmarks])

class OneEuro:
    def __init__(self, min_cutoff, beta):
        self.min_cutoff = min_cutoff
        self.beta = beta
        self.state = {}

    def sample(self, name, values, t):
        prior = self.state.get(name)
        change = np.zeros_like(values)
        filtered = values
        if prior and 0 < (dt := t - prior[0]) < .2:
            _, raw, last_value, last_change = prior
            derivative_alpha = 1 / (1 + 1 / (2 * math.pi * dt))
            change = last_change + derivative_alpha * ((values - raw) / dt - last_change)
            cutoff = self.min_cutoff + self.beta * np.abs(change)
            alpha = 1 / (1 + 1 / (2 * math.pi * cutoff * dt))
            filtered = last_value + alpha * (values - last_value)
        self.state[name] = (t, values, filtered, change)
        return np.round(filtered, 5).tolist()

def extract(path, models, sign, name, original):
    _, _, _, duration, tracked = scan(path, models)
    filter_world = OneEuro(1.8, 45)
    filter_image = OneEuro(1.5, 4)
    frames = []
    body = None
    samples = {'left': [], 'right': []}
    pose_wrists = {'left': [], 'right': []}
    for timestamp, hands, poses in tracked:
        t = timestamp / 1000
        frame = {'t': t, 'left': None, 'right': None, 'leftImage': None, 'rightImage': None, 'pose': None}
        if poses.pose_landmarks:
            pose = points(poses.pose_landmarks[0])
            span = np.linalg.norm(pose[11, :2] - pose[12, :2])
            if span > .025:
                origin = (pose[11] + pose[12]) / 2
                body = (origin, span)
                normalized = (pose[list(POSE_JOINTS.values())] - origin) / span
                frame['pose'] = dict(zip(POSE_JOINTS, filter_image.sample('pose', normalized, t)))
                for side, index in (('left', 15), ('right', 16)):
                    if poses.pose_landmarks[0][index].visibility > .6:
                        pose_wrists[side].append(frame['pose'][side + 'Wrist'][:2])
        slots = {}
        for category, image, world in zip(hands.handedness, hands.hand_landmarks, hands.hand_world_landmarks):
            label = category[0].category_name.lower()
            if label not in ('left', 'right'):
                continue
            if label in slots:
                label = 'right' if label == 'left' else 'left'
            slots[label] = (image, world)
        for label, (image, world) in slots.items():
            frame[label] = filter_world.sample(label, points(world), t)
            if body:
                origin, span = body
                shifted = points(image)
                # Hand z is wrist-relative. Anchor it to the pose wrist's depth.
                if poses.pose_landmarks:
                    shifted[:, 2] += poses.pose_landmarks[0][15 if label == 'left' else 16].z
                normalized = (shifted - origin) / span
                frame[label + 'Image'] = filter_image.sample(label, normalized, t)
                samples[label].append(np.array(frame[label + 'Image'])[:, :2])
        frames.append(frame)

    def motion(sequence):
        if len(sequence) < 4:
            return 0
        positions = np.array(sequence)
        wrist = positions[:, 0]
        shape = positions[:, 1:] - wrist[:, None, :]
        wrist_motion = np.linalg.norm(np.quantile(wrist, .95, axis=0) - np.quantile(wrist, .05, axis=0))
        shape_motion = np.linalg.norm(np.quantile(shape, .90, axis=0) - np.quantile(shape, .10, axis=0), axis=1).mean()
        return wrist_motion + shape_motion * 1.8

    movement = {side: motion(sequence) for side, sequence in samples.items()}
    for side, sequence in pose_wrists.items():
        if len(sequence) >= 4:
            wrist_range = np.quantile(sequence, .95, axis=0) - np.quantile(sequence, .05, axis=0)
            movement[side] = max(movement[side], np.linalg.norm(wrist_range))
    strongest = max(movement, key=movement.get)
    weakest = min(movement.values())
    hands_used = 'both' if weakest >= max(.35, movement[strongest] * .39) else strongest
    return {'id': sign, 'name': name, 'source': 'INCLUDE: ' + original, 'fps': FPS,
            'duration': round(duration, 5), 'handsUsed': hands_used, 'frames': frames, 'keyframes': []}

def run_ffmpeg(*args):
    subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', *map(str, args)], check=True)

def process(job):
    sign, name, takes, pick, models, output = job
    candidates = [(number, path, original, analyze(path, models)) for number, path, original in takes if not pick or pick == number]
    if not candidates:
        raise ValueError(f'Unknown take {pick} for {sign}')
    def quality(take):
        metrics = take[3]
        return (metrics['poseCoverage'] + metrics['handCoverage'] + metrics['bothCoverage'] * 1.6
                - metrics['frontality'] * .24 - metrics['area'] * .30)
    number, path, original, analysis = max(candidates, key=quality)
    raw = output / 'raw' / (sign + path.suffix)
    video = output / 'videos' / (sign + '.mp4')
    shutil.copy2(path, raw)
    start, end = analysis['start'], analysis['end']
    crop = ':'.join(map(str, analysis['crop']))
    filters = f'crop={crop},scale=-2:720:out_range=tv,setsar=1,fps={FPS}'
    run_ffmpeg('-ss', start, '-i', raw, '-t', end - start, '-vf', filters, '-an', '-c:v', 'libx264',
               '-color_range', 'tv', '-video_track_timescale', 90000, '-threads', 2, '-preset', 'veryfast', '-crf', 23, '-pix_fmt', 'yuv420p', '-movflags', '+faststart', video)
    run_ffmpeg('-ss', (end - start) / 2, '-i', video, '-frames:v', 1, '-q:v', 3,
               output / 'posters' / (sign + '.jpg'))
    data = extract(video, models, sign, name, original)
    (output / 'data' / (sign + '.json')).write_text(json.dumps(data, separators=(',', ':')) + '\n')
    summary = {'take': number, 'source': path.name, **analysis, 'frameCount': len(data['frames']),
               'handsUsed': data['handsUsed'],
               'trackedFrames': sum(bool(frame['left'] or frame['right']) for frame in data['frames']),
               'candidates': {take[0]: {**take[3], 'score': quality(take)} for take in candidates}}
    print(sign, summary, flush=True)
    return sign, summary

def refresh_data(job):
    sign, name, original, models, output = job
    data = extract(output / 'videos' / (sign + '.mp4'), models, sign, name, original)
    (output / 'data' / (sign + '.json')).write_text(json.dumps(data, separators=(',', ':')) + '\n')
    return sign, data

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('models', type=Path)
    parser.add_argument('--takes', type=Path)
    parser.add_argument('--output', type=Path, default=OUTPUT)
    parser.add_argument('--extract-only', action='store_true', help='Refresh landmark JSON for the selected takes already encoded')
    parser.add_argument('--workers', type=int, default=3)
    args = parser.parse_args()
    picked = json.loads(args.takes.read_text()) if args.takes else {}
    source_notes = args.source / 'SOURCES.md'
    groups = {}
    names = {}
    pattern = r'^\| (.+?) \| (\d+) \| `([a-z_]+)/([^`]+)` \| `([^`]+)`'
    for name, number, sign, filename, original in re.findall(pattern, source_notes.read_text(), re.MULTILINE):
        names[sign] = name
        groups.setdefault(sign, []).append((int(number), args.source / sign / filename, original))
    if len(groups) != 15 or any(len(items) != 3 for items in groups.values()):
        raise ValueError('Expected 15 signs with three takes each in SOURCES.md')
    for directory in ('raw', 'videos', 'posters', 'data'):
        (args.output / directory).mkdir(parents=True, exist_ok=True)
    shutil.copy2(source_notes, args.output / 'raw' / 'SOURCES.md')
    if args.extract_only:
        report_path = args.output / 'raw' / 'TAKES.json'
        report = json.loads(report_path.read_text())
        jobs = [(sign, names[sign], next(original for number, _, original in takes if number == report[sign]['take']),
                 args.models, args.output) for sign, takes in groups.items()]
        with ProcessPoolExecutor(args.workers) as pool:
            for sign, data in pool.map(refresh_data, jobs):
                report[sign]['handsUsed'] = data['handsUsed']
        report_path.write_text(json.dumps(report, indent=2) + '\n')
        return
    jobs = [(sign, names[sign], takes, picked.get(sign), args.models, args.output) for sign, takes in groups.items()]
    with ProcessPoolExecutor(args.workers) as pool:
        report = dict(pool.map(process, jobs))
    (args.output / 'raw' / 'TAKES.json').write_text(json.dumps(report, indent=2) + '\n')

if __name__ == '__main__':
    main()
