# CCNA Web Lab

**Open the topology editor in your browser: https://ramazan-ryu.github.io/CCNA-web-env-1.2/**
(drawing only; for real devices, install the full app below and connect your EVE-NG server)

Draw network topologies in the browser and run them on **real virtual devices managed by your own EVE-NG server**.

The app is the user interface and control plane. EVE-NG runs the devices. Nothing here is simulated: a node is shown as running only when EVE-NG says so, and terminal output comes only from the node.

## Start

Needs Node.js 22.13 or newer.

```bash
npm ci
npm start            # http://127.0.0.1:8080
```

1. The first start prints a **setup code**. Open the app and create the administrator with it.
2. Open **EVE-NG server**, enter the address and a dedicated EVE-NG account, press **Test connection**, then **Save**.
3. Open **Device images** and test an image you are licensed to use.
4. Create a lab, draw it, press **Start lab**, then double-click a running node for its console.

For other people to reach it, use HTTPS: see [deployment](docs/DEPLOYMENT.md).

## What needs what

| Feature | Works without EVE-NG | Needs an EVE-NG server | Also needs your licensed images |
|---|---|---|---|
| Draw, label, arrange, undo, save, share, duplicate labs | yes | | |
| Import and export `.unl` and `.json` | yes | | |
| Starter topologies (original drawings, no vendor files) | yes | | |
| Users, activity log, 7 languages, light and dark theme | yes | | |
| Connection health and server load | | yes | |
| Device types and image status | | yes | |
| Send a lab to EVE-NG, notice outside changes, load it back | | yes | yes, except for devices built into EVE-NG |
| Start, stop, restart, reset nodes | | yes | yes, same exception |
| Real device consoles | | yes | yes, same exception |

Cisco Packet Tracer is not part of this: it has no server or API to connect to, and its files cannot be opened here.

## Limits of this version

- One EVE-NG server. The adapter and the database already carry a server id for more.
- Telnet consoles only. VNC and RDP nodes start normally, but the app says it cannot show their console.
- EVE-NG Community runs one lab at a time through this app, because its console ports repeat between labs of one account.
- Text boxes and pictures inside an imported `.unl` are listed as not imported.
- Developed against EVE-NG's documentation, the open-source UNetLab code and a test double. On a real **EVE-NG 6.2.0-4 Community** server (24 December 2026) the sign-in check, network types, device types and node list were read and match. **Creating labs, starting nodes and consoles have not been run there yet**: use the [acceptance list](docs/DEPLOYMENT.md#first-check-on-your-server).

## Documents

- [Architecture, verified integration method, phased plan](docs/ARCHITECTURE.md)
- [Where images may come from, and how to practise with real Cisco IOS](docs/IMAGES.md)
- [Host requirements, ports, TLS, backup, first check](docs/DEPLOYMENT.md)

## Development

```bash
npm test             # backend, sync, console gateway and translations
npm run build:pages  # the drawing-only site, published from the gh-pages branch
```

`tests/fake-eve.js` imitates EVE-NG for tests only. The app cannot load it.
Translations are in `web/locales/*.json`; a test fails when a language misses a text.
