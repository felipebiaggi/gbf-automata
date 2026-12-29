# Issue #1: anticheat

Archived copy of the GitHub issue thread, kept here for reference.

- Opened by: kapdon
- Opened: 2025-03-16 16:10:34 UTC
- Closed: 2025-03-19 19:05:07 UTC (completed)
- Labels: enhancement

---

## kapdon — 2025-03-16 16:10:34 UTC

was looking into do something similar myself, but I'd recommend not doing direct DOM manipulation due to anti cheat

https://gist.github.com/kapdon/31fc6e511ae4d65efc5ff354e246a865

i had some opencv hacky implantation, but I think the right approach is through android emulators, using uiautomator2 or something.

e.g. like https://github.com/LmeSzinc/StarRailCopilot

anyways good luck!

---

## felipebiaggi — 2025-03-17 01:47:12 UTC

Hello, I appreciate the deobfuscation of the anti-cheat, it will be a great help. Regarding their monitoring of DOM manipulation, I already suspected it was happening, but I hadn’t yet discovered the mechanism they were using.

As for my implementation, the extension only observes DOM changes using MutationObserver; I neither add nor modify any elements.

Please correct me if I’m wrong, but based on my research, there doesn’t seem to be a way to detect extensions that merely observe DOM changes without modifying it.

---

## kapdon — 2025-03-17 03:46:51 UTC

Yes, but that's not entirely correct. If you see the anti-cheat method regarding the `XMLHttpRequest`, they can also override `MutationObserver` the same way, or monitor `querySelector`, especially for 'hot' elements regarding raids for example.
You can make it harder for them by using other methods to semantically select what you want, but ultimately the problem remains: the attack surface for them to detect you is simply too big - websocket, runtime messages, etc.
They have already demonstrated using global overrides and performance pattern via heartbeat on how certain things are supposed to function.
With the game being 10 years old, they have had sufficient time to cover their bases. In addition, I've found histories of batch ban waves over the years.
I applaud you to direct efforts towards Android automation - it's a lot less of a problem being one ring level up on the userspace APKs. Plus, SkyLeap browser gives you points! 😂

---

## felipebiaggi — 2025-03-17 09:51:30 UTC

> they can also override MutationObserver the same way, or monitor querySelector, especially for 'hot' elements regarding raids for example

Yes, they do this with console.log to make debugging more difficult, and since you pointed out that the codebase is so old, it's hard to know what else they have monkey-patched.

I imagine the only viable approach would be to go for a pure OCR strategy (which I was trying to avoid for performance reasons).

Once again, I appreciate the warning and the suggestion to explore the APK and Android emulation approach.

