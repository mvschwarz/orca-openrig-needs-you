# OpenRig Needs you for Orca

When an agent in your [OpenRig](https://www.openrig.dev) team needs a decision from you, this panel shows the question in Orca's sidebar. Pick an option, approve, or answer in your own words without leaving Orca. The agent that asked gets your answer and carries on.

- **What it shows:** each card names the agent that asked, the question, its options (the recommended one marked) and a box for your own words.
- **Where the count shows:** Orca's status bar reads **OpenRig 2** while two questions wait on you.
- **Which questions:** those your local OpenRig daemon holds for you. They live in OpenRig's queue, so answering here is the same as answering in OpenRig Studio, and nothing is lost if Orca is closed. Questions held by daemons on your other machines aren't listed yet.

## Install

You need Orca 1.4.248 or later, and the OpenRig daemon running on this machine (`rig status`).

1. In Orca, open **Settings → Plugins**, turn plugins on, and install **OpenRig Needs you** from the community catalog, or from this repository (`mvschwarz/orca-openrig-needs-you`). From a terminal: `orca plugin install mvschwarz/orca-openrig-needs-you`.
2. Orca asks you to approve it, because it runs a small worker process on your machine (see "What it can do" below).
3. Open the **OpenRig Needs you** panel in the right sidebar.

If your daemon isn't on the default port, open the panel's **Settings** and set the daemon URL (for example `http://127.0.0.1:7433`). Leave "You" blank to answer as the person your daemon already knows you as, or enter your person address.

## What it can do

The worker talks only to the OpenRig daemon at the URL you set:
- **Reads:** your open questions (`GET /api/attention?kind=action`) and each one's text and options (`GET /api/queue/<id>`), every 5 seconds.
- **Writes:** only your answers, through the daemon's answer route (`POST /api/mission-control/action`), the same one OpenRig Studio uses. Each answer names the question's revision, so a question someone already answered elsewhere isn't answered twice.

Orca grants it: its own storage (for the URL and your person address), and desktop notifications when a new question arrives. It sends nothing anywhere else.

## Questions it doesn't show

- **Updates:** OpenRig rows marked as an update for you ("FYI, done") are not questions, so they don't appear here. Read them in OpenRig Studio or with `rig queue list`.
- **OpenRig's own checks:** rows OpenRig writes for itself, such as stuck-work sweeps, are left out.

## Uninstall

Remove it in **Settings → Plugins**. Nothing changes in OpenRig: answered questions stay answered, and open ones stay open for Studio or the CLI.

## License

MIT
