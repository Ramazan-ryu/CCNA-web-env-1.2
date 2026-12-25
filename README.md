# CCNA Web Lab

**Open it in your browser, nothing to install: https://ramazan-ryu.github.io/CCNA-web-env-1.2/**

There are two versions:

| | Website | Full app |
|---|---|---|
| Devices | Simulated in your browser, like Packet Tracer, and labelled so | Real virtual devices on your own EVE-NG server |
| Command line | Cisco-style commands, Linux and Windows network commands | Whatever the real system offers |
| Install | Nothing | Node.js and an EVE-NG server |
| Saved | In that browser. Export a lab to back it up | On your server |

The full app never simulates: a node is shown as running only when EVE-NG says so, and terminal output comes only from the node.

## Website: first steps

1. **New lab** > **First network** > **Create lab**.
2. Double-click **PC1** and type `ping 192.168.2.10`.
3. Double-click **R1** and type `enable`, then `show ip interface brief`. Press `?` for help and Tab to complete a word.

To build your own, add devices from the left, connect them with **Cable**, then type commands or use the windows. Double-click opens a device: routers and switches show their command line, computers and phones their screen.

- **Computers** (Linux or Windows): desktop with network settings, terminal, browser, services and a console app. In the terminal, `nmtui`, `nmcli`, `ip`, `ipconfig` and `netsh` change the same settings.
- **Cables:** copper straight-through and cross-over, fiber optic (gigabit ports), serial and console. Automatic picks the right copper cable.
- **Subnetting:** its own tab with 8 short lessons, exercises that explain every answer, a 10-question exam, a calculator and a VLSM planner that can turn a plan into a configured lab. IPv4 only. The **Videos** part plays the free English course of the YouTube channel [Subnetting.net](https://www.youtube.com/@Subnettingnet/courses) in YouTube's own player; the lessons and exercises here are our own.
- **Several cables at once:** connect two network devices and enter the number of cables, up to 16. Missing ports are added. **Join them into one EtherChannel** also types the LACP commands on both devices.
- **EtherChannel:** `channel-group 1 mode active` on switches and routers. On a router the address belongs on `interface port-channel 1`, or on `port-channel 1.10` for a VLAN. Eight cables carry traffic; with LACP eight more wait as a reserve. `show etherchannel summary` also says why a port is not in the bundle.
- **Backup gateways:** `standby` (HSRP versions 1 and 2), `vrrp` and `glbp` on routers and layer 3 switches, with `track` to watch the uplink. Try the starter **Backup gateways**.
- **More ports:** the panel adds network cards to computers and servers, Ethernet ports to routers and switches, and serial modules to routers. A Linux server with two cards routes after `sysctl -w net.ipv4.ip_forward=1`.
- **Firewall:** double-click it to open its windows: quick setup, interfaces and VLANs, rules, NAT with port forwarding, DHCP, routes and a log. Every change is made with ordinary commands, which the window shows.
- **Ports:** select a device, choose the kind of port and how many, and press **Add**: FastEthernet, GigabitEthernet (copper or fiber), TenGigabitEthernet, a serial module, a network card or a Wi-Fi card.
- **Switches:** a layer 2 switch has VLANs only. A layer 3 switch also accepts `ip routing` and `no switchport`.
- **Server programs:** open the desktop of a computer or server for a network test, remote login, files, Syslog, firewall and mail. **Services** has web, DNS, DHCP, TFTP, Syslog, mail, RADIUS/TACACS+ and IoT.
- **Access control:** standard, extended, named and IPv6 access lists, lists on switch ports, VLAN access maps, port security, DHCP snooping, ARP inspection, and logins checked by a RADIUS or TACACS+ server (`aaa new-model`).
- **Wi-Fi controller (WLC):** give it an address, add networks, then set **Managed by** on each access point. A network can be open, use one password, or check users by RADIUS, and can have its own VLAN. The access point puts clients straight into that VLAN, so its switch port must be a trunk.
- **Wi-Fi:** add an access point, then choose its network on a laptop, smartphone or IoT device. The outline shows the range. A device outside it loses the connection.
- **Walls:** add **Wall** or **Room** from the bottom of the list and choose the material, from plasterboard to metal. The outline of an access point shrinks behind it. The panel of a laptop shows signal, channel, speed, loss and who disturbs it. A microwave oven disturbs 2.4 GHz, so channel 36 helps. Try the starter **Wi-Fi with walls and interference**.
- **Cisco ASA:** its command line has named interfaces, security levels, objects, NAT, access groups and `packet-tracer`. The `enable` password is empty. The plain **Firewall** has windows and router commands instead.
- **Controller command line:** select the controller and press **Open terminal**. It takes commands such as `show wlan summary` and `config wlan create`.
- **802.1X:** give the computer a user under **Sign-in at the switch port**, add the same user to the RADIUS service, and set `authentication port-control auto` on the port. `vlan20` after a user puts the computer into VLAN 20.
- **Real Linux:** open it on the desktop of a computer or server. A real kernel 6.8 with BusyBox starts in your browser in a few seconds, and its network card is connected to your lab: `ping`, `traceroute`, `nslookup`, `wget` and `telnet` go through your cables. Other devices can open connections to it too: type `httpd -h /var/www` for a web server or `telnetd` for logins. Files in `/root`, `/home`, `/etc` and `/var/www` are kept in this browser when you turn it off. At most two run at once. It has no package manager.
- **Call a person:** a real call to somebody on another computer. One presses **Start a call** and sends the code by any messenger, the other pastes it and sends a code back. Sound and text go directly between the two browsers, encrypted. The code contains your IP address, and a public address service (Google or Cloudflare) is asked for it. Some company and mobile networks block direct connections; then the call fails and says so.
- **Working together:** **More > Work together > Invite a person** makes a code, the other person opens the site, presses **Join a lab** and sends a code back. Everyone can add devices, draw cables and type commands, and sees the others' pointers. The browsers talk directly, encrypted. The code contains your IP address and lets one person into the lab, passwords in its configurations included. It ends when the host closes the lab, and each person keeps a copy.
- **Physical view:** **More > Physical view** shows buildings, rooms and racks. Drag a device to its place, or press it and choose. The view adds up the cable lengths: copper stops working beyond 100 m and fiber beyond 10 km.
- **Overloaded lines and QoS:** **Streams** on a computer's desktop sends voice, video or file copies all the time, and shows rate, loss, delay and the bottleneck. A full line turns red. Then try `class-map`, `policy-map` and `service-policy` on the router.
- **NTP and SNMP:** routers and switches take `ntp server`, `ntp master` and keys, `snmp-server community`, `snmp-server host` and `snmp-server enable traps`. A server can answer NTP and collect traps under **Services**. The **SNMP** window or `snmpwalk` in a terminal reads a device.
- **IP phones:** the router needs DHCP with `option 150` and `telephony-service`; the phone's panel shows the commands. A PC can be connected behind the phone, with a voice VLAN on the switch.
- **IoT:** turn on the IoT service on a server, enter its address on each device, then open **My devices** on a computer or smartphone. **Automation** there makes rules such as "motion turns on the lamp". There are 33 kinds, from lamps to flood sensors.
- **Surroundings:** set temperature, light, smoke, wind and the time of day. Sensors read them, and heaters, windows and sprinklers change them. Try the **Smart home** starter.
- **Simulation:** press **Simulation**, choose two devices and **Send**. The packet travels along the cables, one step at a time, and each step shows its layers.
- **Selecting:** drag over an empty place to select several devices. The bar that appears aligns, spaces, colours, copies, groups into a zone or deletes them. Hold Space or use the hand to move the view. Ctrl+A, C, V, D and G work too.
- **Colours:** 16 for devices, cables, notes and zones, 8 of them neon. The drop at the top right colours the whole site.
- **Cables:** select one to add delay, jitter or loss, to unplug it for a while, or to record its traffic as a `.pcap` file for Wireshark.
- **More > Exercise goals** checks what must work and shows a score. **More > Saved versions** keeps the last 10 states of a lab.
- **Other devices:** printer, tablet, an Internet provider with its own web pages, and a phone and chat program on every computer.
- **Calls inside a lab:** phones ring. During a call, type a sentence and the browser reads it aloud, or hold the microphone button and hear your recording. Everything happens in your own browser, and nothing is sent anywhere.

**Simulated:** VLANs, trunks, spanning tree, EtherChannel, port security, static routes, RIP, EIGRP and BGP (IPv4 and IPv6), OSPF, OSPFv3, HSRP, VRRP, GLBP, GRE and IPsec tunnels with IKEv1 and IKEv2, QoS, NTP, SNMP, 802.1X, DHCP, NAT, access lists with time ranges, MAC access lists, SSH and Telnet between devices, DNS and web servers, IP telephony with calls and sound, Wi-Fi with range, walls, channels and interference, a stateful firewall (`ip inspect`), a Cisco ASA style firewall, a controller command line, IoT devices with rules and surroundings, cable quality, and printing. **More > Packet list** shows where a packet was dropped and why.

**Limits of these parts:**

- BGP for IPv6 needs neighbours with ordinary addresses, not link-local ones, and carries IPv6 routes only between such neighbours. Routing protocols find their result at once, without visible hello packets and timers.
- IPsec uses a shared key, site to site, through crypto maps or tunnel interfaces. IKEv2 works on routers, not on the ASA. There is no remote access VPN or DMVPN.
- HSRP, VRRP and GLBP serve IPv4 only. A backup takes over at once, whatever the timers say. The simulator lets any router bundle eight ports and any layer 3 switch run GLBP; real models differ.
- QoS is worked out from the rates of the streams, not packet by packet. File copies slow down to fit, voice and video do not.
- SNMP is version 2c, without version 3.
- Working together and calls need a direct connection between the browsers. There is no relay server, so some company and mobile networks block them. Both were tested between two separate browsers on one computer, sound level included, not between two computers.
- The ASA has no contexts, failover, inspection of web content or ASDM. The controller command line covers networks, interfaces, access points, clients and RADIUS.
- The Windows computer is an imitation: command line, PowerShell basics, files, processes and services. Windows itself may not be distributed. For Linux there is an imitation and a real system.

**Not simulated:** PPPoE, NetFlow and programmable boards. The simulator is original code and contains no Cisco software, because Cisco does not allow it to be distributed.

## Import and export

| Program | Import | Export |
|---|---|---|
| EVE-NG | `.unl`, `.zip` | `.zip` for its Import page, `.unl` |
| GNS3 2.2 | `.gns3`, `.gns3project` | `.gns3project`, `.gns3` |
| Cisco Modeling Labs | `.yaml` | `.yaml` |
| This app | `.json` | `.json` |
| Cisco Packet Tracer | `.pkt`, through Packet Tracer (see below) | `.pkt`, through Packet Tracer, or a kit to build it by hand |

### Packet Tracer

Cisco encrypts `.pkt` and does not publish the format, so this app does not touch the file. Packet Tracer opens and saves it, and the network travels as code through the free third-party extension [PTBuilder](https://github.com/kimmknight/PTBuilder).

- **From Packet Tracer:** choose **Import lab** and pick the `.pkt`. The page shows the steps: open it in Packet Tracer, **Extensions > Builder Code Editor > Export > Copy**, paste the code here. The code is read, never run.
- **To Packet Tracer:** choose **Export > Cisco Packet Tracer (.pkt)**, copy the code, then in Packet Tracer **Builder Code Editor > Paste > Run** and **File > Save As**.

Devices this simulator does not know are listed as not imported. Wi-Fi settings, extra network cards, fiber modules, and DNS and DHCP services on a server have to be set by hand in Packet Tracer; the export lists them. A Cisco ASA arrives as a 5506-X with its cables and its configuration, which the code types in line by line. Walls and the physical view stay behind. The generated code was run through the extension's real source with an imitation of Packet Tracer, not yet in Packet Tracer itself. After **Run**, the code checks itself and shows a message: `OK: 5 devices, 4 cables`, or a list of what is missing. Firewall protection uses `ip inspect`, which on a 2911 needs the `securityk9` license.

Exported files contain no device images; install those in the target program.

## Full app: start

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
| Import and export (see above) | yes | | |
| Starter topologies (original drawings, no vendor files) | yes | | |
| Users, activity log, 7 languages, light and dark theme | yes | | |
| Connection health and server load | | yes | |
| Device types and image status | | yes | |
| Send a lab to EVE-NG, notice outside changes, load it back | | yes | yes, except for devices built into EVE-NG |
| Start, stop, restart, reset nodes | | yes | yes, same exception |
| Real device consoles | | yes | yes, same exception |

## Limits of this version

- One EVE-NG server. The adapter and the database already carry a server id for more.
- Telnet consoles only. VNC and RDP nodes start normally, but the app says it cannot show their console.
- EVE-NG Community runs one lab at a time through this app, because its console ports repeat between labs of one account.
- For EVE-NG, GNS3 and CML, laptops, smartphones, printers and IoT devices are exported as computers, access points and IP phones as bridges, a Wi-Fi controller as a server, added ports as ordinary ones, and serial cables between routers as Ethernet. A firewall is exported as a router. Its `ip inspect` protection does not work on CML IOL-XE images.
- Colours, zones, goals, cable quality, streams, the physical view and surroundings are kept only in this app's own `.json`.
- What an imported file holds but this app cannot show, such as pictures, is listed after the import.
- GNS3 exports carry the drawing and PC addresses, but not router configurations, because their routers need an image first.
- Developed against EVE-NG's documentation, the open-source UNetLab code and a test double. On a real **EVE-NG 6.2.0-4 Community** server (24 December 2026) the sign-in check, network types, device types and node list were read and match. **Creating labs, starting nodes and consoles have not been run there yet**: use the [acceptance list](docs/DEPLOYMENT.md#first-check-on-your-server).

## Documents

- [Research: EVE-NG, GNS3 and Packet Tracer, and what this site took from them (in Russian)](docs/RESEARCH.md)
- [How the small Linux is built](linux/build.sh), and [its licences](web/vm/LICENSES.txt)
- [Architecture, verified integration method, phased plan](docs/ARCHITECTURE.md)
- [Where images may come from, and how to practise with real Cisco IOS](docs/IMAGES.md)
- [Host requirements, ports, TLS, backup, first check](docs/DEPLOYMENT.md)

## Development

```bash
npm test             # backend, sync, consoles, simulator, file formats and translations
npm run build:pages  # the website, published from the gh-pages branch
```

`tests/fake-eve.js` imitates EVE-NG for tests only. The app cannot load it.
Translations are in `web/locales/*.json`; a test fails when a language misses a text.
