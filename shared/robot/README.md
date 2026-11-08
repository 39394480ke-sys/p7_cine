# shared/robot

- `urdf/`, `mjcf/`, `meshes/`: the cine model (camera bracket on link6, tool0 at the Ø7 hole on the mounting plate),
  copied from `reBot_B601_DM_custom` commit 8e16882. Only the meshes these two files use are copied.
- `defaults/`: factory templates. `robot_config.json` limits, speeds, `parking_q` and `payload_calib_q` are
  placeholders until measured on the real arm (`calibrated: false`).
  `payload_calib_q` was picked in MuJoCo: no self-collision, at least 3 cm from the ground, tool0 above 0.5 m.
  The camera body is not in the model, so check these poses on the real arm with the camera mounted.
