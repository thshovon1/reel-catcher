# Windows check

Tests Reel Catcher on a Windows computer in Chrome, Edge or Opera. It uses its own empty browser profile, needs no
administrator rights, sends nothing anywhere and does not touch an installed Reel Catcher.

1. Get the kit: a ZIP file named `Reel-Catcher-<version>-Windows-Validation.zip` if the
   [release](https://github.com/thshovon1/reel-catcher/releases) has one, or build it (needs Python 3 with Pillow, and FFmpeg):

   ```bash
   python windows/build.py extension windows-kit
   ```

2. Unzip it and double-click `RUN-WINDOWS-QA.cmd`. It takes about five minutes and opens a report at the end.

[README-FIRST.txt](README-FIRST.txt) explains what is tested and what to do when something is missing. So far the kit has only
been run on Linux (64 passed, 0 failed, 5 not applicable).
