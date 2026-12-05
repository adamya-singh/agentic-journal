# PS4 Jellyfin playback: what the code can't tell you

- PS4: Switchfin 0.9.4 (SFIN00000) plays from http://10.44.44.3:8096 over the Pi's PS4-Direct network; the laptop's USB adapter wlan1 is .3 and the internal Wi-Fi stays on the building's internet. Network runbook: ~/projects/ps4-halo-network/DIRECT-MEDIA.md.
- Account: non-admin `ps4`, made by `scripts/setup-ps4-user.py`; credentials in ~/media-stack/ps4-credentials.json. configure-switchfin.py is for first login only: never overwrite a running client's /data/Switchfin/config.json.
- Exposure: ps4-jellyfin.socket proxies only 10.44.44.3:8096 on wlan1; UFW allows only the Pi, 10.44.44.1.
- No progress sync with the Journal, and the Journal's one-stream guard does not see Switchfin: use one player at a time.
- Subtitles need /data/Switchfin/subfont.ttf (DejaVu Sans) and a full Switchfin restart.
- The client may report DirectPlay during HLS; trust TranscodingInfo.
- Wi-Fi: the stock rtw88_8822bu driver dropped (firmware tx-report failures) even at -50 dBm. Fix: RinCat 88x2bu DKMS at 465ae7c and /etc/modprobe.d/ps4-usb-vendor.conf (blacklists only rtw88_8822bu; rtw_switch_usb_mode=2 puts the adapter on USB 2, because USB 3 still dropped). Profile ps4-direct-client is pinned to the Pi's BSSID, channel 36.
- Never reload or blacklist the shared rtw88 core or pci modules (the internal uplink uses them). Rollback: /usr/local/sbin/ps4-wifi-stock-rollback (interrupts streaming).
