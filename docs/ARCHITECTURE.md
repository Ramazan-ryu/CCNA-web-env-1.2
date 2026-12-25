# Architecture

## Overview

```mermaid
flowchart LR
  subgraph Users
    B[Browser<br>editor, terminal]
  end
  subgraph App server
    P[TLS proxy or built-in TLS]
    A[App backend<br>users, labs, audit]
    D[(SQLite<br>EVE-NG password encrypted)]
    R[EVE-NG adapter]
    G[Console gateway]
  end
  subgraph Private management network
    E[EVE-NG API]
    N[Node consoles<br>telnet]
  end
  B -- HTTPS --> P --> A
  B -- WebSocket over TLS --> P --> G
  A --- D
  A --> R -- HTTPS, cookie session --> E
  G -- TCP --> N
```

The browser never learns the EVE-NG address, account or console ports. (Administrators see the address.)

| Part | File | Job |
|---|---|---|
| Web API, sessions, access rights | `server/app.js` | Every lab call checks view, edit or owner |
| Runtime | `server/runtime.js` | Settings, node state, start and stop, limits, image tests |
| Adapter | `server/eve/adapter.js` | The only file that knows EVE-NG endpoints. A second backend implements the same methods |
| HTTP client | `server/eve/client.js` | Login, timeouts, retries for reads only, TLS |
| Sync | `server/eve/sync.js` | Topology to EVE-NG and back, one result per object |
| Topology model | `server/topology.js` | Checks before anything is stored |
| File formats | `web/js/formats.js` | EVE-NG, GNS3, CML, Packet Tracer kit. Shared by browser and server |
| Packet Tracer | `web/js/ptscript.js` | Writes and reads PTBuilder code. Packet Tracer handles the `.pkt` file itself |
| Simulator, website only | `web/js/sim/` | `engine.js` moves frames and packets, `ios.js` and `host.js` are the command lines, `nmtui.js` the text menus, `sim.js` follows the drawing and runs Wi-Fi, calls and IoT, `fw.js` turns the firewall windows (`simfw.js`) into commands, `access.js` adds access lists, AAA and TFTP copies, `simapps.js` and `simwlc.js` draw the server programs and the Wi-Fi controller, `export.js` fits port names to the target program, `things.js` holds the smart devices and their surroundings, `pcap.js` writes recorded frames, `routing.js` has RIP, EIGRP, BGP and OSPFv3, `vpn.js` GRE and IPsec, `guard.js` 802.1X, MAC access lists and time ranges, `asa.js` and `wlccli.js` two more command languages, `radio.js` signal, walls and channels, `os.js` the files, programs and shells of the imitated computers |
| Real Linux, website only | `web/js/vm.js`, `vmnet.js`, `web/vm/`, `linux/` | v86 emulates a PC in the browser. `vmnet.js` is the other end of its network card: it answers ARP and DHCP and turns its ICMP, DNS and TCP into packets of the simulator. Connections work both ways, and `vmfiles.js` keeps its files in the browser (IndexedDB). `linux/build.sh` builds the kernel and the disk |
| Calls between people | `web/js/people.js`, `rtc.js` | WebRTC without a signalling server: the two codes carry the compressed session descriptions |
| Working together, website only | `web/js/share.js`, `merge.js` | The host's browser is the centre. Changes travel over WebRTC data channels, and `merge.js` joins edits of different parts of a lab |
| Subnetting page | `web/js/subnet.js`, `learn.js` | Arithmetic, exercises and planner without DOM, and the page itself |
| Physical view, website only | `web/js/physical.js`, `sim/place.js` | Buildings, rooms, racks and cable lengths |
| Protocols, website only | `web/js/sim/routing.js`, `vpn.js`, `qos.js`, `ops.js`, `fhrp.js` | Routing, tunnels, quality of service with streams, NTP and SNMP, backup gateways |
| Drawing tools | `web/js/overlay.js`, `palette.js`, `simmode.js`, `simextra.js` | Selecting, aligning and zones; colours; the packet player; panels for surroundings, cables, goals and versions |
| Console gateway | `server/consoles.js` | WebSocket to telnet, replay after a dropped connection |

## Verified integration method

Checked on 24 December 2026. **Sources:** [D] EVE-NG's [API how-to](https://www.eve-ng.net/index.php/how-to-eve-ng-api/), [U] the open-source [UNetLab code](https://github.com/dainok/unetlab) EVE-NG grew from, [S] the open-source [evengsdk](https://github.com/ttafsir/evengsdk) client, [C] the official cookbooks ([Community 6.3](https://www.eve-ng.net/wp-content/uploads/2025/04/EVE-CE-BOOK-6.3-2024.pdf), [Professional 6.6](https://www.eve-ng.net/wp-content/uploads/2024/05/EVE-PE-BOOK-6.6-2024.pdf)), [F] an EVE-NG forum post, [R] read on a real EVE-NG 6.2.0-4 Community server.

| Need | Call | Source | Note |
|---|---|---|---|
| Sign in | `POST /api/auth/login` with `html5: -1` | D, S, F | `-1` asks for native consoles, so node URLs are `telnet://host:port` |
| Connection check | `GET /api/auth` | D, R | Light and quick |
| Version, server load | `GET /api/status` | D, R | Optional. "PRO" in the version text means Professional |
| Device types, images | `GET /api/list/templates/`, `/{template}` | D | Image list is in `options.image.list`. Types without an image end in `.missing` [R] |
| Labs, folders | `/api/labs`, `/api/folders` | D | |
| Nodes | `/api/labs/{path}/nodes` | D, U | Older releases return no id; the app then finds the node by name |
| Cables | create a bridge, then `PUT .../nodes/{id}/interfaces` | U, S | `{"0": "5"}` joins port 0 to network 5, `{"1": "2:17"}` is a serial cable, `""` disconnects |
| Start, stop, wipe | `GET .../nodes/{id}/start` and so on | D | Professional stop adds `/stopmode=3` [S] |
| Startup config | `PUT .../configs/{id}` | U, S | Professional also needs `cfsid` |
| Node state | `status` in the node list | U | 0 and 1 stopped, 2 and 3 running |

What this means for the design:

- **One dedicated account.** A second login with the same user ends the first [D]. The app keeps one session.
- **"Started" is not proof.** Users report success answers for nodes that never start. The app shows "Starting" until the node list says running, and an error after 90 seconds.
- **Start and stop are GET requests.** They are never retried automatically.
- **One running lab on Community.** Console ports are `32768 + 128 x tenant + node id` [U], so two labs of one account would share ports.
- **`/api/status` can hang.** On the real 6.2.0-4 server it did not answer within half a minute, while other calls worked. The app therefore asks for it rarely and in the background, and never treats it as proof that the server is offline.
- **No file access.** The API cannot upload images or read permissions. The image page gives exact host commands instead, and a test start is the proof.

EVE-NG does not publish a complete API reference, and its staff suggest watching the browser's own calls for the rest [F]. Rows without [D] can therefore differ between releases. When a call is refused, the app shows EVE-NG's own message.

## State and conflicts

- `Send to EVE-NG` compares the drawing with what is on the server and changes only the differences. Each object reports its own result, and sending again retries only what failed.
- After every sync the app stores a fingerprint of the remote lab. If it changes, the user chooses to load the EVE-NG version or overwrite it. Moving nodes on the canvas does not count.
- Two people editing one lab: the second save is refused, and that person can load the newer version or keep a copy.

## Security

- EVE-NG password: AES-256-GCM in the database, key from `APP_SECRET`. Never sent to browsers or logs. Changing the server address requires typing it again, so a saved password cannot be sent to another host.
- App passwords: scrypt. Sessions: random, stored hashed, HttpOnly and SameSite=Strict cookies.
- Consoles: same-origin check, signed-in user, edit right on that lab. Losing access closes open consoles. The gateway connects only to the configured host.
- Activity log: who, what, which lab or node, result. No passwords or console text.

## Phases

| Phase | Content | EVE-NG needed | State |
|---|---|---|---|
| 1. Browser MVP | Editor, labs, sharing, import and export, users, languages, themes | no | done |
| 2. EVE-NG MVP | Health, templates and images, sync, start and stop, telnet consoles, limits, activity log | yes | done, needs acceptance on a live server |
| 3. Hardening | Acceptance on your exact edition, fixes for its differences, load test | yes | next |
| 4. More console types | VNC and RDP through Apache Guacamole, packet capture | yes | later |
| 5. Second backend | Cisco Modeling Labs adapter, which brings licensed Cisco IOS images | CML instead | proposed |
| 6. Scale | Several EVE-NG servers, teams, single sign-on, one EVE-NG account per user | yes | later |
