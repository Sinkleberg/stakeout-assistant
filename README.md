# Stakeout Assistant

Stakeout Assistant prepares a fieldbook for total-station stakeout from CSV coordinates or LandXML 1.1 survey data. For each target, it calculates the horizontal direction relative to the orientation point, the zenith angle (both in gon) and the slope distance in metres.

## How to use it

1. Download the [standalone HTML file](dist/stakeout-assistant.html) and open it in your browser. It works offline.
2. Select a CSV or LandXML file with **Choose File**, or paste its contents and click **Load Points**. To try the tool, use the [sample CSV](tests/fixtures/example.csv).
3. Select the station, orientation and target points. With the sample, use `ST1` as the station, `OR1` as the orientation and `P1` as the target.
4. Click **Calculate and add row to Fieldbook**. Repeat for each target, then click **Download Field-book CSV** before closing or refreshing the page.

For your own CSV, use `Name,X,Y,Z,h`. In metres, `X` is easting, `Y` is northing and `Z` is ground elevation. The optional `h` is the instrument height at a station or the prism height at a target. It defaults to zero.
