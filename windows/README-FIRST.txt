REEL CATCHER: CHECK ON YOUR WINDOWS COMPUTER

1. Right-click this ZIP file, choose "Extract All..." and open the new folder.
2. Double-click RUN-WINDOWS-QA.cmd.
3. Type the number of the browser (Opera is listed first when it is installed).
4. A new, empty browser window opens. Leave it in front for about 3 minutes.
   At the end it asks for three clicks on a test page. You can skip that.
5. The report opens by itself. Everything is also in the folder "results".

If Windows says "Windows protected your PC": the script is not signed. Choose
"More info", then "Run anyway", or read RUN-WINDOWS-QA.ps1 first. It is plain text.

If the window says "One step needs you": Chrome and some other browsers do not let
a program add an extension. The page shows the folder to choose. Add the test copy
in THAT window only. It is a throwaway profile.

WHAT IT DOES NOT DO
- It does not open or change your own browser profile, or your installed Reel Catcher.
- It switches no browser protection off, and asks for no password.
- It needs no administrator rights, no installation and no internet connection.
- It sends nothing anywhere. The clips are synthetic. No real chat is tested.

WHAT YOU NEED
- Windows 10 or 11 with its own PowerShell 5.1 (already there).
- One of: Opera, Opera GX, Chrome, Edge, Brave, Vivaldi, Chromium. Version 120 or newer.
- Optional: FFmpeg. If "ffprobe" and "ffmpeg" can be started from a command window,
  the finished files are also checked with them.

OTHER WAYS TO START IT (in a command window, in this folder)
  RUN-WINDOWS-QA.cmd -Browser opera        one browser
  RUN-WINDOWS-QA.cmd -All                  every browser found, one after the other
  RUN-WINDOWS-QA.cmd -SkipClicks           nothing to click
  RUN-WINDOWS-QA.cmd -List                 only show what was found
  RUN-WINDOWS-QA.cmd -BrowserPath "D:\Apps\Opera\opera.exe"

WHAT THE WORDS MEAN
  PASSED   worked on this computer.
  FAILED   did not work. Please keep the results ZIP.
  N/A      this browser cannot do it (for example no AAC encoder), or you skipped it.

Results may contain the browser version, Windows version, processor and graphics card.
Your user name and computer name are replaced before anything is written.
