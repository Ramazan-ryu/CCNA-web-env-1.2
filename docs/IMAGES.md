# Where device images may come from

EVE-NG and GNS3 are only the engine. The device software (Cisco IOS and others) belongs to its vendor, and this project neither contains nor downloads it. Checked on 24 December 2026.

| Source | Use in EVE-NG with this app | Cost |
|---|---|---|
| **VPCS**, built into EVE-NG | Yes, nothing to install. Simple PCs with ping and trace | free |
| **VyOS** rolling builds | Yes, [EVE-NG guide](https://www.eve-ng.net/index.php/documentation/howtos/howto-add-vyos/). Routing, OSPF, NAT, firewall | free |
| **Arista vEOS-lab** | Yes, [EVE-NG guide](https://www.eve-ng.net/index.php/documentation/howtos/howto-add-arista-veos). Its commands are close to Cisco IOS, so it suits CCNA practice: VLANs, trunks, spanning tree, OSPF | free with an Arista account |
| **Cisco images through a support contract** (employer or school) | Yes, if that contract entitles you to the image | contract |
| **Images from Cisco Modeling Labs**, free or paid | **No.** Cisco [licenses them for use inside CML only](https://developer.cisco.com/docs/modeling-labs/cml-free/) | |
| "Free Cisco image" collections on GitHub, Telegram, file hosts | **No.** Copies without a licence, and nobody vouches for what is in them | |

Read each vendor's current terms before you install something.

## If you want real Cisco IOS for CCNA

Use **[Cisco Modeling Labs Free](https://developer.cisco.com/docs/modeling-labs/cml-free/)**. It is Cisco's own lab server, costs nothing, includes IOL routers, IOL-L2 switches and ASAv, and runs up to 5 network devices at once.

It is a separate server, so this app cannot drive it yet. It has its own API, and the backend adapter (`server/eve/adapter.js`) was kept separate so that a CML adapter can be added next to the EVE-NG one.

## Install an image

Open **Device images** in the app as administrator. The guide there checks folder and file names against your EVE-NG server and prints the exact commands. Then press **Refresh** and **Test image**.
