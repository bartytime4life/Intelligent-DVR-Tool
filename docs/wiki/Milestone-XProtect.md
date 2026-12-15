# Milestone XProtect

[Guide index](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Guide-index) · [Local previews](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Camera-sources) · [Backup](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/OEM-backup) · [Field checks](#field-checks)

Use the **Open Network Bridge** for live video. Use a **Smart Client export** to review a finished recording. XProtect continues managing its own recordings. This patch has synthetic test coverage only. No installed XProtect site has been qualified.

## One live camera

1. Ask the administrator for a dedicated viewer assigned to the bridge, its private IPv4 address, RTSP port and an authorized camera GUID. Milestone lists an existing licensed XProtect VMS as a prerequisite and no separate bridge license. Confirm the component is installed and configured. Use a trusted private network because this RTSP path is unencrypted. The local app saves credentials in its private configuration file.
2. In Management Client, select the recording server and camera. On **Info**, Ctrl-click the preview to find the camera GUID.
3. Start the installed [DVR Companion](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/OEM-backup) or analysis-enabled local service. In **Monitor → Local DVR / IP camera → Add camera or DVR source**, choose **Connect to this computer** if prompted. Select **Milestone XProtect** in **Source type**.
4. Use a unique name and the bridge address. Enter its RTSP port (normally 554). Port 580 normally handles ONVIF requests. Paste the camera GUID or [choose from an inventory](#choose-from-an-inventory), choose a stream below and enter the assigned viewer login. Start with an authorized H.264 stream up to 1920 × 1080. The bridge also lists H.265 and MJPEG. Verify each codec independently on each PC.
5. Choose **Save camera source**. Return to Monitor, load the saved channel and connect explicitly. Check a moving scene against Smart Client. Disconnect when finished. Saving does not connect, record or start AI.

| Live stream choice | App builds | When to use |
|---|---|---|
| Bridge default | `/live/<camera-guid>` | Administrator specifies no stream suffix |
| Stream 0 through 15 | `/live/<camera-guid>/<number>` | Administrator confirms that numbered stream exists |
| Use a stream GUID | `/live/<camera-guid>/<stream-guid>` | Administrator provides a separate stream identifier |

The default omits the suffix. Choosing zero explicitly appends `/0`. A valid ID format cannot confirm stream availability. The app accepts GUIDs with or without paired braces. Switching source type clears the connection fields. Keep addresses, logins and paths out of exported facility plans. A short alias such as “Lobby east” in **Recorder channel** makes a planned camera searchable without linking it to a live source.

## Choose from an inventory

After selecting **Milestone XProtect**, choose **Download JSON template**. An administrator prepares one complete, approved list per site. The sample row is disabled. Replace it with authorized records before use.

1. Choose **Import XProtect inventory**. Verify the site and camera counts. This reads the file in the current tab without contacting XProtect or adding sources.
2. Search by name or GUID. Confirm the full camera GUID, especially for repeated names. Disabled cameras stay visible and cannot be selected. Choose **Use camera** to fill the form. This replaces the current draft, including any bridge address, stream setting or login.
3. Review the suggested source name. Repeated names get a short GUID suffix. Choose a distinct name if already saved. The selected GUID is locked. Verify that the bridge belongs to the displayed site, enter its details and choose the stream.
4. Choose **Save camera source**. Only this camera's normal source fields go to the local service. Return to Monitor and connect explicitly. Select another row for the next source. **Clear inventory** removes the list and any selected draft from the form. Saved sources remain. Loading another file clears the previous selection even if the new file fails validation.

### Prepare the file

Use this app-specific UTF-8 JSON format. Milestone's [Configuration API](https://doc.developer.milestonesys.com/mipvmsapi/api/config-rest/v1/) supports selecting camera fields such as `id` and `displayName`. The [official Python example](https://github.com/milestonesys/mipsdk-samples-protocol/blob/6ffa1fafec50d0ff2e9dfda34290f26503d222a1/RestfulCommunicationPython/restful_communication.py) shows the camera collection in `array`. Use the approved camera GUID and a short display label. Set `enabled` to true only after verifying the camera is enabled and approved for this list. Keep unknown eligibility disabled. Supply the site alias and expected count independently from the approved roster.

```json
{
  "site": "Example site",
  "count": 1,
  "array": [
    {"id": "00000000-0000-0000-0000-000000000001", "displayName": "Example camera", "enabled": false}
  ]
}
```

- Use 1–1,000 rows and a maximum file size of 1 MiB. Names and site labels accept up to 80 characters. Use unique camera GUIDs within each site. Exclude URLs, passwords, account details and extra fields. The entire import is rejected if a row fails validation.
- The count must match the array length. A matching count cannot prove that a roster is complete or current. A site label cannot verify bridge ownership. Confirm both independently.
- The importer reads only the prepared list. It does not retrieve API pages, synchronize changes, store the roster in browser storage or check live permissions. A large list does not increase the local limit of 100 configured sources or the preview limits.

## Troubleshooting

| Symptom | Next check |
|---|---|
| Setup is unavailable | Verify the companion or analysis-enabled launcher. Preview-only startup cannot save new sources. |
| Connection refused or unreachable | Confirm the bridge host and its actual RTSP port with the administrator. This form requires private IPv4. |
| Viewer rejected | Verify the assigned client account, domain format and camera rights with the administrator. Re-enter the password after a save attempt. |
| Stream unavailable | Check camera versus stream GUID. Compare the exact approved selection in a supported player on the same LAN. Smart Client alone does not test the bridge. |
| Image too large or decoder fails | Request a configured lower-resolution stream. Record codec, dimensions and OS. Do not change the primary recording profile. |
| Stale image or interrupted AI | Verify the preview recovers separately. Reconnect as needed and start AI explicitly after recovery. See [capture recovery](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/Live-AI-and-tracking). |

Monitor permits four simultaneous network previews, with a 15-minute session cap and up to four preview frames per second. Live AI allows two sessions at up to five analyzed frames per second each. Actual sampling depends on arriving frames. The [LAN recorder](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/LAN-recording) accepts one configured source. These limits do not establish sustained throughput or five live feeds.

## Finished recordings

In Smart Client select **Media player format → Individual files** with video, MKV or AVI. Preserve masking and all approved segments. Resolution, codec or masking changes can split an MKV export. Record the requested interval, time zone and export settings privately. Verify each segment separately and reconcile the actual start, end, overlaps and gaps with Smart Client. File order and matching hashes alone cannot prove continuous coverage.

Wait for completion. Stage copies of approved segments in an isolated folder. In **Recognition → Use my existing DVR**, select that folder and a separate backup destination. Start backup explicitly. For the first check stage one file and follow [OEM acceptance](https://github.com/bartytime4life/Intelligent-DVR-Tool/wiki/OEM-field-acceptance) to compare the original and copy. Verify decoding separately before analysis. Never point the watcher at the live recording database. Native XProtect packages require Smart Client – Player.

## Field checks

Use a private copy of the [Windows and Linux worksheet](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/verification/xprotect/Field-checks.csv) for each test installation.

Repeat on Windows and Linux. Record app revision, OS, bridge and VMS versions, stream selection type, codec and dimensions. Use aliases in shared reports. Keep credentials, camera identifiers, addresses and footage private. Record PASS, FAIL or UNTESTED per row.

| Check | Evidence needed for PASS |
|---|---|
| Save | Source survives restart and no preview starts automatically |
| One live stream | Correct moving scene agrees with Smart Client, then disconnect and reconnect succeed |
| Interruption on an approved test system | Stale image clears, loss is visible, preview can reconnect and AI stays stopped until requested |
| Finished export | Each segment matches its SHA-256 copy, opens and decodes, and the requested interval is reconciled |
| Coexistence | XProtect recording continues through the trial as verified in Smart Client |
| AI, if enabled | Separate session and backend evidence, known sample labels and explicit human review |

Keep physical acceptance on HOLD until the owner reviews results. No discovery, native archive timeline, alarm synchronization or PTZ controls are included.

## Milestone references

- [Bridge licensing](https://doc.milestonesys.com/tools/milestone-open-network-bridge/2026r2/en/milestone-open-network-bridge-licensing.html) and [dedicated accounts](https://doc.milestonesys.com/tools/milestone-open-network-bridge/2026r1/en/setting-up-milestone-open-network-bridge-security-controls)
- [Live camera and stream paths](https://doc.milestonesys.com/tools/milestone-open-network-bridge/2026r2/en/use-a-media-player-to-view-a-video-stream) and [ports and codecs](https://doc.milestonesys.com/tools/milestone-open-network-bridge/2026r2/en/onvif-clients)
- [Individual exports and MKV splitting](https://doc.milestonesys.com/xprotect/xprotect-smart-client/2026r1/en/media-player-format-settings-individual-files) and [native export formats](https://doc.milestonesys.com/xprotect/xprotect-smart-client/2026r2/en/types-of-formats-for-exports)

---

[Canonical source](https://github.com/bartytime4life/Intelligent-DVR-Tool/blob/main/docs/xprotect.md) · Generated companion; dated evidence, examples and illustrations retain their labels.
