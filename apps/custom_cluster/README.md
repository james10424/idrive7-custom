# Custom Cluster

Redraws the whole instrument cluster: a 1987 Buick Grand National dash, switching to a Sport view round BMW's map while you navigate. Open **Custom Cluster** from the apps menu on the center screen to change it.

## Themes

### Sport

The look of BMW's newer Live Cockpit Sport view.

- **Left:** speed as a blue bracket on BMW's 0 to 200 mph scale (0 to 320 km/h), with a fuel bar inside it.
- **Right:** revs as a red bracket on the M40i's 0 to 7000 rpm scale, with yellow and red marks around your redline, with the gear and an oil temperature bar inside it.
- **Middle:** always open: BMW's map shows through whenever BMW draws it.
- **Bottom:** boost and coolant in the blue and red strip, plus the clock, range and outside temperature.
- **While navigating:** the strip becomes the route's progress, filling from the right, with the distance left and the time left at its ends.

<p align="center"><img src="../../docs/images/cluster-sport.gif" width="900" alt="Sport theme while navigating"><br><sub>While navigating: BMW's map shows in the middle (black here)</sub></p>

### Phantom

Three round dials on black, after a Rolls-Royce Phantom's cluster: thin chrome bezels, a lit ring of marks, white numbers and slim white needles.

- **Left:** the power reserve, 0 to 100 %: what is left of the engine's peak power (100 at idle, falling as you use it, 0 with the engine off), with the gear number on its hub.
- **Middle:** the speed, 0 to 160 mph or 0 to 260 km/h, with the range at the bottom and the selector position (P R N, D / S / M) on its hub.
- **Right:** fuel up the left side (E to F) and oil temperature up the right (C 50 °C to H 150 °C, 110 °C straight out, as Grand National's gauge), with the boost on its hub (one decimal, bar or psi), and the clock and the outside temperature at the bottom. BMW's own gear box shows in its upper middle.

### Grand National (1987)

The look of a 1987 Buick Grand National's dash: chrome frames, white numbers, pink needles and an orange VFD.

<p align="center"><img src="../../docs/images/cluster-regal.gif" width="900" alt="Grand National theme"></p>

- **Left pod:** a 12 V voltmeter (8 to 16 V), with the parking brake lamp (red PARK BRAKE, or green AUTO HOLD while Auto Hold holds the car), the gear number (in orange VFD digits, a dash when there is none), and under it P R N D S in see-through white with a red needle behind them, showing through the selected one (S also in M). It eases from letter to letter, passing N as BMW's selector does, and stays put when the car sends no gear.
- **Right pod:** oil temperature (50 / 110 / 150 °C), with the CRUISE lamp (lit green while ACC is on), the clock and the outside temperature under it.
- **Middle, top:** a needle over a straight row of mph numbers, 5 to 85, with 55 in amber at the centre. Over the 55, the speed in big orange VFD digits (mph or km/h by the Speed and distance setting); under it, a rolling odometer: six drums of white digits that turn as a real one's do (miles or km by the Speed and distance setting; the last drum turns with the distance driven), and the needle sweeps over it. No turn signals: BMW's own indicator sound stays.
- **Middle, bottom:** the fuel gauge in the middle as the Grand National's (UNLEADED FUEL ONLY over it, PREMIUM FUEL under it, E, the pump and F standing on the line its marks split at), a yellow LED boost bar (0 to 1.5 bar) on its left, and on its right an LED rev bar from 0 to 7000 rpm, green with each 1000's segment orange, under a red mark from your redline to the end.
- **Bottom:** BMW's belt light and gear letter. There is no map window.

What never changes while driving (the chrome frames, the marks, the coloured zones and the labels) is drawn once, as one compressed image, and only what moves is drawn live over it: 1.5 MiB of cluster-render's pixel memory instead of 7.4, and a much smaller shader. It needs cluster-render 0.5.9 or later, as Custom HUD does.

More themes are on the way.

## Navigation and Off

- **While navigating:** while BMW's route guidance is on, the cluster switches to this theme (Sport by default, with the map window open), and back to your theme when the route ends.
- **Off (BMW's own cluster):** pick it as the theme and the app draws nothing, so BMW's cluster comes back.
- **With Custom HUD:** both show together on cluster-render 0.5.1 or later (the panel has its own scene id). On older versions, or if the KOMBI refuses the panel's id, they take turns; see [Both apps at once](../../README.md#both-apps-at-once).

## Settings

- **Theme:** Grand National, Phantom or Sport (or Off).
- **While navigating:** Sport with the map, Grand National, Off, or no change.
- **Speed and distance, Temperature, Pressure, Fuel and consumption:** each Auto (as the car's iDrive is set), or US (mph and mi, °F, psi, gal and mpg) or metric (km/h and km, °C, bar, L and l/100km), so you can mix them.
- **Fuel tank:** where the fuel gauge's full mark is. Auto takes it from the car's model (a G20 3 Series 59 L, a 330e 40 L, an X3 65 L; others: the app's default), or pick 40, 50, 59, 65 or 83 L.
- **Clock:** 12-hour or 24-hour.
- **Redline:** where Grand National's rev LEDs turn yellow, and where the red marks start on Sport's rev scale (they always cover at least the last 500 rpm, and the yellow marks sit in the 700 rpm before them).
- **Demo data:** fake driving data for trying it out parked.
- **Calibration grid:** a theme that draws lines every 50 px with labels, for checking on a photo where things land on the real screen. It also carries a few test marks used to measure cluster-render's limits on the car.

**Shift grades:** every upshift is graded on its peak rpm. EARLY means more than 250 rpm under the shift point, LATE more than 200 over it, LIMITER within 60 rpm of the redline, and anything in between is SPOT ON.

## Requirements

[cluster-render](https://github.com/robertnisipeanu/idrive-apps), installed from the `robertnisipeanu/idrive-apps` Store source or `james10424/idrive-apps-lib`, 0.5.1 or later to show together with the other app.

## On the car

Tested on a 2020 M340i. cluster-render draws up to 64 layers per connection (since 0.4.2), and every theme uses far fewer. Still to be checked:

- whether Sport and Grand National draw complete (if not, the first row of the app's page says how many parts are drawn and why the rest are not);
- whether BMW's warning lights still show over the dash (start the car with a seat belt off and look);
- the switch to Sport when route guidance starts, and the map window's position;
- how the colours and edges look on the real screen.

Version history is in the repo's [CHANGELOG.md](../../CHANGELOG.md).
