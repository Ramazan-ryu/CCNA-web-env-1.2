#!/bin/sh
case $1 in
  deconfig) ip addr flush dev $interface; ip link set $interface up; ip addr add 169.254.77.2/30 dev $interface;;
  bound|renew) ip addr flush dev $interface; ip addr add $ip/$mask dev $interface; ip addr add 169.254.77.2/30 dev $interface; for r in $router; do ip route add default via $r; done; : > /etc/resolv.conf; for d in $dns; do echo "nameserver $d" >> /etc/resolv.conf; done;;
esac
