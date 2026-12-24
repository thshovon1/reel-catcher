#!/bin/sh
# Makes the test clips (needs ffmpeg) and a throwaway certificate for the Instagram-style feed test (needs openssl).
set -e
cd "$(dirname "$0")"
mkdir -p fixtures/feed
cd fixtures
ff() { ffmpeg -loglevel error -y "$@"; }
ff -f lavfi -i testsrc=size=720x1280:rate=30 -f lavfi -i sine=frequency=440:sample_rate=44100 -t 6 -c:v libx264 -pix_fmt yuv420p -c:a aac -movflags +faststart reel.mp4
ff -f lavfi -i testsrc2=size=640x360:rate=25 -t 4 -c:v libx264 -pix_fmt yuv420p -an -movflags +faststart loop.mp4
ff -t 2.5 -f lavfi -i testsrc=size=320x240:rate=10 -vf "split[a][b];[a]palettegen[p];[b][p]paletteuse" anim.gif
ff -t 4 -f lavfi -i color=c=0x2050c0:size=640x360:rate=30 -t 4 -f lavfi -i sine=frequency=330:sample_rate=44100 -c:v libx264 -pix_fmt yuv420p -c:a aac -movflags +faststart blue.mp4
# same-length reels in five colours, as fragmented MP4 with picture and sound apart (the way feeds stream them)
cd feed
for c in red:0xd02020 green:0x20a040 blue:0x2050c0 yellow:0xe0d020 magenta:0xc020c0; do
  n=${c%%:*}; col=${c##*:}
  ff -t 6 -f lavfi -i "color=c=$col:size=360x640:rate=30" -c:v libx264 -profile:v baseline -level 3.0 -pix_fmt yuv420p -g 30 -an -movflags frag_keyframe+empty_moov+default_base_moof ${n}_v.mp4
  ff -t 6 -f lavfi -i "sine=frequency=440:sample_rate=44100" -c:a aac -b:a 96k -movflags frag_keyframe+empty_moov+default_base_moof ${n}_a.mp4
done
openssl req -x509 -newkey rsa:2048 -nodes -keyout key.pem -out cert.pem -days 30 -subj "/CN=www.instagram.com" 2>/dev/null
echo "test clips made in $(pwd)/.."
