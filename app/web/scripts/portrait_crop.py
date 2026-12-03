"""Crops a photograph to a 144 px square WebP centred on the face.

    python portrait_crop.py <image in> <webp out>

One rule for everyone: OpenCV's face detectors (frontal first, then profile) find the largest face, and the square crop
makes its box 58% of the side with its centre at mid-height, moved only as far as the photograph's
edges require. Exits 2, writing nothing, when no face is found. Called by portraits.ts.
"""

import sys

import cv2

SIZE = 144
FACE_SHARE = 0.58


CASCADES = ("haarcascade_frontalface_default.xml", "haarcascade_frontalface_alt2.xml", "haarcascade_profileface.xml")


def detect(gray, cascade_file: str, mirrored: bool):
    """The largest face one cascade finds, as (x, y, w, h) in the picture's own coordinates, or None."""
    width = gray.shape[1]
    cascade = cv2.CascadeClassifier(cv2.data.haarcascades + cascade_file)
    smallest = max(24, min(gray.shape[:2]) // 20)
    seen = cv2.flip(gray, 1) if mirrored else gray
    for neighbours in (5, 4, 3):
        faces = cascade.detectMultiScale(seen, scaleFactor=1.1, minNeighbors=neighbours, minSize=(smallest, smallest))
        if len(faces):
            x, y, w, h = max(faces, key=lambda f: int(f[2]) * int(f[3]))
            return (width - x - w if mirrored else x), y, w, h
    return None


def largest_face(image):
    """A front-facing face when there is one, else a face in profile (either side) or in three quarters."""
    gray = cv2.equalizeHist(cv2.cvtColor(image, cv2.COLOR_BGR2GRAY))
    for cascade_file in CASCADES:
        for mirrored in (False, True) if "profile" in cascade_file else (False,):
            face = detect(gray, cascade_file, mirrored)
            if face is not None:
                return face
    return None


def main(source: str, target: str) -> int:
    image = cv2.imread(source, cv2.IMREAD_COLOR)
    if image is None:
        print(f"cannot read {source}", file=sys.stderr)
        return 1
    height, width = image.shape[:2]
    face = largest_face(image)
    if face is None:
        print("no face found", file=sys.stderr)
        return 2
    x, y, w, h = (float(v) for v in face)
    side = min(w / FACE_SHARE, width, height)
    left = min(max(x + w / 2 - side / 2, 0), width - side)
    top = min(max(y + h / 2 - side / 2, 0), height - side)
    square = image[round(top) : round(top + side), round(left) : round(left + side)]
    out = cv2.resize(square, (SIZE, SIZE), interpolation=cv2.INTER_AREA)
    if not cv2.imwrite(target, out, [cv2.IMWRITE_WEBP_QUALITY, 80]):
        print(f"cannot write {target}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 3:
        print(__doc__, file=sys.stderr)
        sys.exit(64)
    sys.exit(main(sys.argv[1], sys.argv[2]))
