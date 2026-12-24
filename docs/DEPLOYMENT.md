# Deployment

## EVE-NG host

This app connects to an existing EVE-NG server. Install EVE-NG from its own documentation.

| Item | Requirement |
|---|---|
| Processor | Intel VT-x with EPT, or the AMD equivalent, switched on in the BIOS. EVE-NG calls this [mandatory](https://www.eve-ng.net/index.php/supported-hardware-and-software-systems/) |
| System | Ubuntu Server 24.04 LTS, 64-bit, for current releases |
| Inside a hypervisor | Proxmox, VMware ESXi 6.7+, Workstation or Player 16+, Fusion 8+, Google Cloud. Pass hardware virtualization through to the VM. EVE-NG recommends a physical server, because nested virtualization is slower |
| Disk | One disk, or equal disks as RAID or LVM. SSD or NVMe is best |

**Memory** decides how many nodes run. Add up the `ram` value of every node that runs at once, add the memory for the system itself, and leave about 20% free. As a rough start (planning estimates, check each image's own requirements):

| Lab | Processors | Memory | Disk |
|---|---|---|---|
| Up to 10 IOL or VPCS nodes | 4 | 8 GB | 60 GB |
| 10 vIOS or vIOS-L2 nodes | 8 | 16 GB | 100 GB |
| Several CSR1000v, firewalls or SD-WAN nodes | 16 or more | 64 GB or more | 300 GB or more |

**Network cards.** `pnet0` is the management card. Use a second card (`pnet1`) for lab traffic to the outside, so labs never touch the management network.

## Connections and ports

| From | To | Port | For |
|---|---|---|---|
| Browsers | App (proxy) | 443 TCP | App and consoles, both over TLS |
| App | EVE-NG | 443 or 80 TCP | API. Use the address that opens EVE-NG in your browser |
| App | EVE-NG | 32768 to 40000 TCP | Telnet consoles, Community |
| App | EVE-NG | 1 to 65000 TCP | Telnet consoles, Professional (dynamic) |
| Administrator | EVE-NG | 22 TCP | Copying images, maintenance |

Console ranges are from EVE-NG's cookbooks. Allow them **from the app server only**. Consoles are unencrypted telnet between the app and EVE-NG, so keep that path on a private network or in a VPN. Never open EVE-NG to the internet.

## EVE-NG account

Create a separate user for this app. It must be able to create labs and start nodes; on Community that is an administrator. Do not use it anywhere else, since a second login ends the app's session.

## Run the app

**Behind Caddy, with automatic certificates (Docker):**

```bash
export DOMAIN=labs.example.com APP_SECRET="$(openssl rand -base64 48)"
docker compose -f deploy/compose.yaml up -d --build
docker compose -f deploy/compose.yaml logs app      # shows the setup code
```

Store `APP_SECRET` in a password manager. Without it the saved EVE-NG password cannot be read and must be typed again.

**Without Docker:** copy `.env.example` to `.env`, set `TLS_CERT` and `TLS_KEY` (or a proxy with `TRUST_PROXY=1` and `COOKIE_SECURE=1`), then `npm ci --omit=dev && npm start`.

**Self-signed EVE-NG certificate:** paste it into *EVE-NG server > CA or self-signed certificate*. The name or address in it must match the address you enter.

## First check on your server

Do this once per EVE-NG version, before others use the app:

1. *Test connection* shows the right version and edition.
2. *Device images* lists the images you installed.
3. *Test image* on one image ends as "Verified".
4. A lab with two nodes and one cable: *Send to EVE-NG*, then open it in EVE-NG's own page. Nodes and cable are there.
5. *Start lab*: both nodes become green here and in EVE-NG.
6. Open a console, type a command, reload the page, open it again.
7. Rename a node in EVE-NG. Within about a minute the app offers to load or overwrite.
8. *Stop lab*, then delete it with its copy on EVE-NG.

If a step fails, the message contains EVE-NG's own answer. The app's log has the call that failed, without secrets.

## Backup and recovery

| What | Where | How |
|---|---|---|
| App data | `DATA_DIR/app.db` | `sqlite3 app.db ".backup app-backup.db"` while running, or stop the app and copy the folder |
| Encryption key | `APP_SECRET`, or `DATA_DIR/secret.key` | Store apart from the database backup |
| EVE-NG labs | `/opt/unetlab/labs` | Copy the folder |
| Unsaved node disks | `/opt/unetlab/tmp` | Large. Export configurations on the devices instead |
| Images | `/opt/unetlab/addons` | Keep your original vendor files |

To restore: put `app.db` and the key back, start the app, and open each lab. If the EVE-NG file is gone, *Send to EVE-NG* builds it again from the drawing. Device configurations come back only if they were saved as startup configuration.
