# Security

## Reporting a problem

Please report a vulnerability privately through GitHub: on this repository, open the
**Security** tab and choose **Report a vulnerability**. Don't open a public issue for it.

A confirmed problem is fixed on `main`, and the report is
published once the fix is out.

## What's in scope

- The full app's API routes, especially the radio relay (`/api/beaconamp/relay`): anything that
  lets a request reach a private address, or lets another website use someone's local copy.
- The static demo on GitHub Pages: script injection through a station
  name, a link title or a stored playlist.

How the full app defends itself is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#who-may-call-the-api-full-app).

## Supported versions

Only the latest commit on `main` gets fixes.
