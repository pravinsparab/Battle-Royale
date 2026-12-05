export function renderHowToPlayMarkup(): string {
  return `
    <div class="howto-grid">
      <div>
        <div class="field-label">MATCH OBJECTIVE (25 CONTENDERS)</div>
        <ol class="howto-steps">
          <li><strong>Drop In:</strong> Press <kbd>Space</kbd> to jump from the plane, then steer with <kbd>WASD</kbd> onto a named POI.</li>
          <li><strong>Break &amp; Loot:</strong> Punch or shoot brown crates for guns, ammo, Lv.1 to Lv.3 Vests, Boosters (Energy/Pills for passive HP regen), grenades, and meds.</li>
          <li><strong>Weapon Sight Range:</strong> Keep inside the white safe zone while tracking rivals. Your active weapon sets your sight circle (Fists: 3 tiles, Sniper: 21 tiles).</li>
          <li><strong>Water &amp; Bridges:</strong> Swimming slows you down and locks all weapons, grenades, and heals. Cross rivers and island channels on bridges to keep firing.</li>
          <li><strong>Outplay &amp; Survive:</strong> Use <kbd>Space</kbd> or <kbd>Shift</kbd> to dash dodge, detonate red barrels, hide in bushes, and finish as #1.</li>
        </ol>
      </div>
      <div>
        <div class="field-label">DESKTOP CONTROLS</div>
        <div class="keybind-list">
          <div class="keybind-row"><span class="keys"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> / Arrows</span><span>Move &amp; Steer Parachute</span></div>
          <div class="keybind-row"><span class="keys"><kbd>Mouse</kbd> + <kbd>LMB</kbd></span><span>Aim &amp; Fire / Punch / Throw</span></div>
          <div class="keybind-row"><span class="keys"><kbd>RMB</kbd></span><span>Toggle Sniper Scope</span></div>
          <div class="keybind-row"><span class="keys"><kbd>Space</kbd> / <kbd>Shift</kbd></span><span>Drop from Plane / Tactical Dash</span></div>
          <div class="keybind-row"><span class="keys"><kbd>R</kbd></span><span>Reload Equipped Gun</span></div>
          <div class="keybind-row"><span class="keys"><kbd>E</kbd> / <kbd>F</kbd></span><span>Swap Ground Weapon</span></div>
          <div class="keybind-row"><span class="keys"><kbd>1</kbd> to <kbd>8</kbd></span><span>Guns (1-2), Fists (3), Nade (4), Meds (5-6), Boost (7-8)</span></div>
          <div class="keybind-row"><span class="keys"><kbd>H</kbd> / <kbd>?</kbd></span><span>Toggle Field Guide In-Match</span></div>
        </div>
        <div class="field-label" style="margin-top:12px">TOUCH CONTROLS (MOBILE)</div>
        <div class="keybind-list">
          <div class="keybind-row"><span class="keys">Left Stick</span><span>Move &amp; Steer Parachute</span></div>
          <div class="keybind-row"><span class="keys">Right Stick</span><span>Aim (pull to edge to auto-fire)</span></div>
          <div class="keybind-row"><span class="keys">Action Cluster</span><span>FIRE, DASH / DROP, RLD, SWAP, SCOPE</span></div>
          <div class="keybind-row"><span class="keys">Bottom Bar + Top Right</span><span>Tap gear slots, ground swap prompt, or FS</span></div>
        </div>
      </div>
    </div>
  `;
}
