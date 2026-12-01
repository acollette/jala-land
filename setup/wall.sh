#!/bin/sh
# Run ONCE by the owner, with sudo:   sudo sh ~/Documents/jala-land/setup/wall.sh
#
# The wall on the Mac's own network. Every account on a Mac can reach every service that listens on 127.0.0.1, so
# without this the agents' account could reach the live desks' local database and the tunnels to their droplet.
# This tells the system's firewall (pf) that the jala account may open local connections only to what is its own:
# the signer, the two teams' databases, the map, a range of ports kept for the teams' own programs and tests, and
# the ports the system hands out by itself (Claude Code's sandbox passes an agent's commands through a local proxy on
# one of those; none of the live desks' ports is among them). Everything else on this Mac is closed to it. Its access to the internet is not changed.
#
# It adds one rules file and one start-up job; it does not edit /etc/pf.conf. To undo: sudo sh wall.sh remove
set -eu
[ "$(id -u)" = 0 ] || { echo "run with sudo" >&2; exit 1; }

JALA_UID="$(id -u jala)"
RULES=/etc/pf.anchors/jala-land
JOB=/Library/LaunchDaemons/land.jala.wall.plist
ANCHOR=com.apple/jala-land   # under the anchor the stock pf.conf already loads
# Ports of the owner's other work that sit in the range the system assigns by itself, which is opened below: kept closed.
KEPT_CLOSED="55432"

if [ "${1:-}" = remove ]; then
  launchctl bootout system "$JOB" 2>/dev/null || true
  pfctl -a "$ANCHOR" -F rules 2>/dev/null || true
  rm -f "$RULES" "$JOB"
  echo "the wall is removed"; exit 0
fi

cat > "$RULES" <<RULES_END
# Jala Land: what the jala account (uid $JALA_UID) may reach on this Mac itself.
#   9470          the signer
#   5541, 5542    the two teams' own databases
#   4100          the map
#   20000:29999   the teams' own programs and tests
#   49152:65535   ports the system assigns by itself: the proxy of Claude Code's sandbox listens on one
# Only the OPENING of a connection is judged (flags S/SA: the first packet and no other), and no state is kept. A rule
# on every packet would also stop the answers of the account's own listeners, such as the sandbox's proxy, since on
# the loopback an answer is one more packet going out from this account.
block return out quick on lo0 proto tcp from any to any port { $KEPT_CLOSED } flags S/SA user $JALA_UID
pass out quick on lo0 proto tcp from any to any port { 9470, 5541, 5542, 4100, 20000:29999, 49152:65535 } flags S/SA no state user $JALA_UID
block return out quick on lo0 proto tcp from any to any flags S/SA user $JALA_UID
block return out quick on lo0 proto udp from any to any user $JALA_UID
RULES_END

cat > "$JOB" <<JOB_END
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>land.jala.wall</string>
  <key>ProgramArguments</key><array>
    <string>/bin/sh</string><string>-c</string>
    <string>/sbin/pfctl -E; /sbin/pfctl -a $ANCHOR -f $RULES</string>
  </array>
  <key>RunAtLoad</key><true/>
</dict></plist>
JOB_END
chmod 644 "$RULES" "$JOB"

launchctl bootout system "$JOB" 2>/dev/null || true
launchctl bootstrap system "$JOB"
sleep 1
pfctl -E >/dev/null 2>&1 || true
pfctl -a "$ANCHOR" -f "$RULES"

echo "The rules now loaded:"
pfctl -a "$ANCHOR" -s rules
echo
echo "The test: the jala account must NOT reach the live desk's local database (port 5441)."
if sudo -u jala nc -z -G 2 127.0.0.1 5441 >/dev/null 2>&1; then
  echo "FAILED: the jala account can still reach port 5441. Do not start the agents; tell Claude." >&2; exit 1
fi
echo "OK: port 5441 is closed to the jala account."

echo "The test: the jala account must reach a listener of its own on a port the system assigns (the sandbox's proxy)."
OWN=59470
sudo -u jala sh -c "nc -l 127.0.0.1 $OWN >/dev/null 2>&1 & sleep 1; nc -z -G 2 127.0.0.1 $OWN >/dev/null 2>&1; R=\$?; kill \$! 2>/dev/null; exit \$R" \
  || { echo "FAILED: the jala account cannot reach its own listener on port $OWN. Tell Claude." >&2; exit 1; }
echo "OK: the jala account reaches its own listener on port $OWN."
