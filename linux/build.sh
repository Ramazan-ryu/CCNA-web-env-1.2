#!/bin/bash
# Builds the small Linux of the website from the source packages of Ubuntu 24.04: kernel, musl and BusyBox. Nothing prebuilt is used.
# Needs: apt with "deb-src", gcc, flex, bison, bc, libelf-dev, libssl-dev, cpio, libc6-dev-i386 and about 3 GB of space.
# Usage: ./build.sh WORKDIR  ->  WORKDIR/out/{vmlinuz,initrd}
set -e; here=$(cd "$(dirname "$0")" && pwd); work=${1:?folder}; mkdir -p "$work/out"; cd "$work"
[ -d linux-source-6.8.0 ] || { apt-get download linux-source-6.8.0; dpkg-deb -x linux-source-6.8.0_*.deb kpkg; tar xjf kpkg/usr/src/linux-source-6.8.0/linux-source-6.8.0.tar.bz2; rm -rf kpkg; }
[ -d musl ] || { apt-get source --download-only musl; mkdir musl; tar xzf musl_*.orig.tar.gz -C musl --strip-components=1; }
[ -d busybox ] || { apt-get source --download-only busybox; mkdir busybox; tar xjf busybox_*.orig.tar.bz2 -C busybox --strip-components=1; }
if [ ! -x mroot/bin/musl-gcc ]; then (cd musl; ./configure --target=i386 --prefix="$work/mroot" --syslibdir="$work/mroot/lib" --disable-shared CC="gcc -m32 -march=i686"; make -j"$(nproc)" AR=ar RANLIB=ranlib; make AR=ar RANLIB=ranlib install); ln -sfn "$work/linux-source-6.8.0" hdr; make -C linux-source-6.8.0 ARCH=i386 INSTALL_HDR_PATH="$work/mroot" headers_install; fi
if [ ! -x busybox/busybox ]; then cd busybox; make defconfig; while read -r l; do case $l in \#*|"") ;; *) k=${l%%=*}; sed -i "/^$k=/d;/^# $k is not set/d" .config; [ "${l#*=}" = n ] && echo "# $k is not set" >> .config || echo "$l" >> .config;; esac; done < "$here/busybox.config"; yes "" | make oldconfig >/dev/null; make -j"$(nproc)" CC="env REALGCC=gcc $work/mroot/bin/musl-gcc -m32 -march=i686 -fno-pie -no-pie -Wl,-melf_i386" HOSTCC=gcc; cd ..; fi
rm -rf root; mkdir -p root/{bin,sbin,usr/bin,usr/sbin,proc,sys,dev,etc/init.d,root,home/student,tmp,var/log,var/www,mnt}; cp busybox/busybox root/bin/; (cd root; ./bin/busybox --list-full | while read -r f; do [ "$f" = bin/busybox ] || { mkdir -p "$(dirname "$f")"; ln -sf /bin/busybox "$f"; }; done); cp -r "$here/rootfs/." root/; chmod +x root/init root/etc/udhcpc.sh root/usr/sbin/labagent
(cd root; find . | LC_ALL=C sort | cpio -o -H newc -R 0:0 --quiet) | gzip -9n > out/initrd
cd linux-source-6.8.0; make ARCH=i386 tinyconfig >/dev/null; cat "$here/kernel.config" >> .config; make ARCH=i386 olddefconfig >/dev/null; make ARCH=i386 -j"$(nproc)" bzImage; cp arch/x86/boot/bzImage ../out/vmlinuz; ls -la ../out
