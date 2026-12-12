# Direct humidifier controls

On the existing 1×1 humidifier tile, show the name and a power button at the top, the current humidity and an Adjust menu below, then a target percentage between − and +. Tint the tile only when confirmed on. Power toggles in one tap; each step changes the target by one percentage point immediately without Apply. Keep the existing menu for exact entry and supported modes.

## Approaches

The approved one-point step gives finer control than five-point steps. Keeping the controls inside the tile avoids the extra menu taps of the old design and does not displace any of the twelve landscape iPad 2 widgets. Reuse the existing authenticated humidifier endpoint and confirmation flow rather than adding a second control path.

## Constraints and edge cases

Maintain 44×44 px touch targets, iOS 9 compatibility and the 4×3 layout. Disable invalid directions at the device limits. For a reported 0% below the minimum, allow only + to return to the minimum; mirror this above the maximum. With no target, keep exact entry when available rather than guessing a starting point. Do not send commands while unavailable or pending. Keep the last confirmed state on command failure and show feedback on the card. No layout migration or new device settings.
