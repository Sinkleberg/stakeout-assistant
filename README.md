# Stakeout Assistant

Stakeout Assistant prepares a fieldbook for total-station stakeout from CSV coordinates or LandXML 1.1 survey data. For each target, it calculates the horizontal direction relative to the orientation point, the zenith angle (both in gon) and the slope distance in metres.

## How to use it

1. Download the [standalone HTML file](dist/stakeout-assistant.html) and open it in your browser. It works offline.
2. Select **CSV** or **LandXML 1.1** under **Import format**. Drop a file, use **Choose File**, or paste the contents, then click **Load Points**. A successful import updates the point list and plan. For CSV rows without a header, select **East, North** or **North, East** under **CSV settings**. To try the tool, use the [sample CSV](tests/fixtures/example.csv).
3. Select the station, orientation and target points. With the sample, use `ST1` as the station, `OR1` as the orientation and `P1` as the target.
4. Click **Calculate and add row to Fieldbook**. Repeat for each target, then click **Download Field-book CSV** before closing or refreshing the page.

For your own CSV, use a header such as `Name,Easting,Northing,Z,h` or `Name,Northing,Easting,Z,h`. The legacy `Name,X,Y,Z,h` header means easting first by default. For X/Y coordinates declared in the PREGEO convention, select **X = North, Y = East (PREGEO)** under **CSV X/Y convention** before loading. This setting only changes the meaning of X/Y labels; explicit Easting/Northing headers and LandXML keep their declared axes. The selected convention is retained in the CSV import metadata.

Coordinates and ground elevation are in metres. The optional `h` is the instrument height at a station or the prism height at a target. It defaults to zero.

After editing the point data or changing the CSV order or X/Y convention, click **Load Points** again. A successful load enables **Calculate**.

The offline **Survey plan** shows exported Cartesian points with east to the right and north up at the same scale. Drag or use the arrow keys to pan. Use **Fit to survey** to restore the initial view. LandXML with raw observations and no coordinated points retains the observations without plotting invented points. Switching modes or rejecting a file leaves the existing point list, plan and fieldbook in place.
