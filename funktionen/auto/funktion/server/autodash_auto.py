"""Verbindet einen MG über iSMART mit FHEM.

Startet das Programm saic-python-mqtt-gateway und schränkt es ein:
  - An FHEM gehen nur die Werte aus WERTE, ohne Kontoname und Fahrgestellnummer.
  - Vom MQTT-Server wird nur angenommen, was unten in BEFEHLE steht, und das nicht beliebig oft.
    Auf- und Abschließen, Kofferraum, Hupe und Licht sind von dort aus nicht möglich. Der
    MQTT-Server im Heimnetz hat oft kein Passwort.
Befehle, jeweils unter autodash/auto/:
  aktualisieren     beliebig
  klima             "21 10" | "21 20 frost" | "aus"   Grad, Minuten; frost: bei Frost Scheiben enteisen
  enteisen          beliebig
  batterie          "an" | "aus"
  laden             "an" | "aus"
  ladeplan          "22:00 06:00" | "22:00 06:00 ziel" | "aus"
  ladegrenze        40 bis 100
  abrp              beliebig: letzten Stand gleich an ABRP senden, falls eingeschaltet
Antwort unter autodash/auto/antwort: "<Befehl>|ok|<Zeit>|" oder "<Befehl>|fehler|<Zeit>|<Grund>"
ABRP (A Better Route Planner) bekommt nur etwas, wenn die Datei abrp im Arbeitsordner es sagt:
  token=…  an=1  ort=0    je eine Zeile; ohne ort=1 gehen weder Standort noch Geschwindigkeit hinaus
Aufruf:  autodash_auto.py           Dauerbetrieb
         autodash_auto.py pruefen   Anmeldung prüfen und Autos nennen
"""
import asyncio
import json
import os
import re
import sys
import time

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'gateway'))

THEMA = 'autodash/auto'
ABSTAND = 600
AKKU_MIN = 20       # darunter bleiben Klima und Batterieheizung aus
KLIMA_LAUF = 10     # so viele Minuten läuft die Klimaanlage, dann schaltet das Auto sie selbst ab
FROST = 3           # Grad, ab hier werden die Scheiben enteist
# Befehl: (Sekunden Abstand, höchstens so oft in 24 Stunden). "aus" geht immer.
BEFEHLE = {'klima': (30, 12), 'enteisen': (30, 12), 'batterie': (30, 8), 'laden': (20, 20),
           'ladeplan': (5, 40), 'ladegrenze': (5, 40), 'abrp': (5, 30)}
WERTE = {
    'drivetrain/soc', 'drivetrain/range', 'drivetrain/mileage', 'drivetrain/charging',
    'drivetrain/chargerConnected', 'drivetrain/remainingChargingTime', 'drivetrain/running',
    'drivetrain/auxiliaryBatteryVoltage', 'climate/interiorTemperature', 'doors/locked',
    'doors/driver', 'doors/passenger', 'doors/rearLeft', 'doors/rearRight', 'doors/boot', 'doors/bonnet',
    'windows/driver', 'windows/passenger', 'windows/rearLeft', 'windows/rearRight', 'windows/sunRoof',
    'climate/exteriorTemperature', 'climate/remoteClimateState', 'climate/rearWindowDefrosterHeating',
    'drivetrain/batteryHeating', 'drivetrain/chargingSchedule', 'drivetrain/socTarget',
    'drivetrain/power', 'obc/current', 'drivetrain/chargingStopReason', 'drivetrain/batteryHeatingStopReason',
    'drivetrain/totalBatteryCapacity', 'drivetrain/mileageOfTheDay', 'drivetrain/powerUsageOfDay',
    'drivetrain/mileageSinceLastCharge', 'drivetrain/powerUsageSinceLastCharge',
    'tyres/frontLeftPressure', 'tyres/frontRightPressure', 'tyres/rearLeftPressure', 'tyres/rearRightPressure',
    'location/latitude', 'location/longitude', 'refresh/lastVehicleState', 'info/model', 'available',
}


class Abgelehnt(Exception):
    pass


def uhrzeit(t):
    if not re.fullmatch(r'([01]\d|2[0-3]):[0-5]\d', t):
        raise Abgelehnt('Die Uhrzeit ist nicht lesbar.')
    return t


def kurzplan(text):
    """{"startTime":"22:00","endTime":"06:00","mode":"DISABLED"} wird zu "22:00 06:00 aus"."""
    try:
        p = json.loads(text)
        art = {'UNTIL_CONFIGURED_TIME': 'zeit', 'UNTIL_CONFIGURED_SOC': 'ziel'}.get(p['mode'], 'aus')
        return f"{p['startTime']} {p['endTime']} {art}"
    except (ValueError, KeyError, TypeError):
        return ''


def abrp_wahl():
    """Bei jedem Senden neu gelesen, eine Änderung in AutoDash gilt also sofort."""
    try:
        with open('abrp', encoding='utf-8') as f:
            w = dict(z.strip().split('=', 1) for z in f if '=' in z)
    except OSError:
        return None
    return w if w.get('an') == '1' and re.fullmatch(r'[\w-]{20,80}', w.get('token', '')) else None


def abrp_einbauen(vehicle):
    from integrations.abrp.api import AbrpApi, AbrpApiException

    class Abrp(AbrpApi):
        def __init__(self, schluessel, vin, publisher):
            super().__init__(schluessel, None)
            self.vin, self.publisher, self.stand = vin, publisher, None
            publisher.abrp[vin] = self

        # Standort, Richtung, Höhe und Geschwindigkeit nur auf Wunsch
        def _AbrpApi__extract_gps_position(self, gps_position):
            if (abrp_wahl() or {}).get('ort') != '1':
                return {}
            return AbrpApi._AbrpApi__extract_gps_position(gps_position)

        async def update_abrp(self, vehicle_status, charge_info):
            if vehicle_status is not None and charge_info is not None:
                self.stand = (vehicle_status, charge_info)
            wahl = abrp_wahl()
            if not wahl or self.vin != self.publisher.vin:  # bei mehreren Autos das erste
                return False, 'aus'
            self.abrp_user_token = wahl['token']
            grund = ''
            try:
                ok, _ = await super().update_abrp(vehicle_status, charge_info)
                if not ok:
                    return False, 'unvollständig'
            except AbrpApiException as e:
                # Der Text der Ausnahme enthält das Token und bleibt deshalb hier
                nr = re.search(r'HTTP (\d+) error', str(e))
                grund = ('ABRP kennt das Token nicht.' if nr and nr[1] in ('400', '401', '403')
                         else f'ABRP antwortet mit Fehler {nr[1]}.' if nr else 'ABRP ist nicht erreichbar.')
            except Exception as e:  # noqa: BLE001  ABRP darf die Werte für FHEM nie aufhalten
                grund = f'Unerwarteter Fehler: {type(e).__name__}'
            self.publisher._raus('abrp', f'{"fehler" if grund else "ok"}|{time.time():.0f}|{grund}')
            return not grund, grund or 'ok'

    vehicle.VehicleHandler._VehicleHandler__setup_abrp = (
        lambda self, config, vin_info: Abrp(config.abrp_api_key, vin_info.vin, self.publisher))


def verbinder():
    from publisher.mqtt_publisher import MqttPublisher

    class Verbinder(MqttPublisher):
        vin = None
        letzte = -ABSTAND

        def __init__(self, *a, **k):
            super().__init__(*a, **k)
            self.werte = {}      # letzter Stand vom Auto
            self.zeiten = {}     # wann der Wert zuletzt kam
            self.ergebnis = {}   # Antworten des Programms auf Befehle
            self.verlauf = {}    # wann welcher Befehl lief
            self.aufgaben = set()
            self.runde = None    # zweite Klimarunde
            self.klima_aus = 0   # wann das Auto die Klimaanlage zuletzt abgeschaltet hat
            self.nacheinander = asyncio.Lock()
            self.kann = None
            self.abrp = {}       # Fahrgestellnummer: Verbindung zu ABRP

        def _raus(self, name, payload, *, retain=True, qos=0):
            self._MqttPublisher__background_tasks.spawn(
                self._MqttPublisher__async_publish(f'{THEMA}/{name}', payload, retain=retain, qos=qos), name=name)

        # Ersetzt die einzige Stelle, an der das Programm etwas sendet
        def _MqttPublisher__publish(self, topic, payload, *, retain=True, qos=0):
            teile = topic.split('/vehicles/', 1)
            if len(teile) == 2:
                vin, _, name = teile[1].partition('/')
                if self.vin is None and name in WERTE:
                    self.vin = vin
                if vin != self.vin:  # bei mehreren Autos das erste
                    return
                if name.endswith('/result'):
                    self.ergebnis[name.removesuffix('/result')] = str(payload)
                    return
                if name not in WERTE:
                    return
                if name == 'drivetrain/chargingSchedule':
                    payload = kurzplan(payload)
                self._merken(name, payload)
            elif topic == f'{THEMA}/_internal/lwt':
                name = '_internal/lwt'  # hier meldet der MQTT-Server auch einen Ausfall
            elif topic.endswith('/account/lastLogin'):
                name, payload = 'anmeldung', 'ok'
            elif topic.endswith('/account/lastLoginError'):
                name, payload = 'anmeldung', 'fehler'
            else:
                return
            self._raus(name, payload, retain=retain, qos=qos)

        def _merken(self, name, payload):
            if name == 'climate/remoteClimateState' and payload == 'off' and self.werte.get(name) not in (None, 'off'):
                self.klima_aus = time.monotonic()
            self.werte[name] = payload
            self.zeiten[name] = time.monotonic()
            if self.kann is None:  # FHEM zeigt die Bedienung erst, wenn dieses Programm sie kennt
                h = self.command_listener.vehicle_handlers.get(self.vin) if self.command_listener else None
                if h:
                    self.kann = 'steuern ziel' if h.vin_info.supports_target_soc else 'steuern'
                    self._raus('kann', self.kann)

        def _zahl(self, name):
            try:
                return float(self.werte[name])
            except (KeyError, TypeError, ValueError):
                return None

        def _an(self, name):
            return str(self.werte.get(name)).lower() in ('true', '1')

        # Statt aller Befehle nur die eigenen annehmen
        async def _MqttPublisher__enable_commands(self):
            if self.client and self.is_connected():
                for b in ('aktualisieren', *BEFEHLE):
                    await self.client.subscribe(f'{THEMA}/{b}')

        async def _on_message(self, _client, topic, payload, _qos, retained):
            befehl = topic.removeprefix(f'{THEMA}/')
            if retained or not self.vin:
                return
            if befehl == 'aktualisieren':
                jetzt = time.monotonic()
                if jetzt - self.letzte >= ABSTAND:
                    self.letzte = jetzt
                    self._starten(self._senden('refresh/mode', 'force', antwort=False))
            elif befehl in BEFEHLE:
                text = payload.decode('utf-8', 'replace') if isinstance(payload, bytes) else str(payload)
                self._starten(self._befehl(befehl, text[:40].split()))

        def _starten(self, was):
            t = asyncio.create_task(was)
            self.aufgaben.add(t)
            t.add_done_callback(self.aufgaben.discard)
            return t

        async def _senden(self, name, wert, *, antwort=True):
            """Reicht einen Befehl an das Auto weiter und wartet auf dessen Antwort."""
            self.ergebnis.pop(name, None)
            await self.command_listener.on_mqtt_command_received(
                vin=self.vin, topic=f'{self.get_mqtt_account_prefix()}/vehicles/{self.vin}/{name}/set', payload=wert)
            if antwort and self.ergebnis.get(name) != 'Success':
                grund = str(self.ergebnis.get(name, '')).removeprefix('Failed: ')
                raise Abgelehnt('Das Auto hat den Befehl nicht angenommen.' + (f' ({grund[:120]})' if grund else ''))

        def _begrenzen(self, befehl):
            abstand, oft = BEFEHLE[befehl]
            jetzt = time.monotonic()
            v = self.verlauf[befehl] = [t for t in self.verlauf.get(befehl, []) if jetzt - t < 86400]
            if v and jetzt - v[-1] < abstand:
                raise Abgelehnt('Das ging gerade erst ans Auto. Warte einen Moment.')
            if len(v) >= oft:
                raise Abgelehnt('Heute ging dieser Befehl schon sehr oft ans Auto. Morgen geht es wieder.')
            v.append(jetzt)

        def _bereit(self):
            akku = self._zahl('drivetrain/soc')
            if akku is not None and akku < AKKU_MIN:
                raise Abgelehnt(f'Der Akku ist unter {AKKU_MIN} %.')
            if self._an('drivetrain/running'):
                raise Abgelehnt('Das Auto fährt gerade.')

        async def _befehl(self, befehl, w):
            async with self.nacheinander:
                try:
                    if w != ['aus']:
                        if befehl in ('klima', 'enteisen', 'batterie'):
                            self._bereit()
                        self._begrenzen(befehl)
                    await getattr(self, f'_{befehl}')(w)
                    art, grund = 'ok', ''
                except Abgelehnt as e:
                    art, grund = 'fehler', str(e)
                except Exception as e:  # noqa: BLE001
                    art, grund = 'fehler', f'Unerwarteter Fehler: {type(e).__name__}'
                self._raus('antwort', f'{befehl}|{art}|{time.time():.0f}|{grund}', retain=False)

        def _runde_absagen(self):
            if self.runde:
                self.runde.cancel()
                self.runde = None

        async def _klima(self, w):
            self._runde_absagen()
            if w == ['aus']:
                await self._senden('climate/remoteClimateState', 'off')
                return
            if len(w) < 2 or not w[0].isdigit() or not 16 <= int(w[0]) <= 28 or w[1] not in ('10', '20'):
                raise Abgelehnt('Der Befehl ist nicht lesbar.')
            frost = 'frost' in w[2:] and await self._friert()
            await self._senden('climate/remoteTemperature', w[0])
            await self._senden('climate/remoteClimateState', 'front' if frost else 'on')
            if frost:
                await self._heckscheibe()
            if w[1] == '20':
                self.runde = self._starten(self._zweite_runde())

        async def _zweite_runde(self):
            """Nach etwa zehn Minuten schaltet das Auto die Klimaanlage selbst ab. Dann noch einmal
            einschalten, aber nicht, wenn jemand sie vorher ausgeschaltet hat oder losgefahren ist."""
            start = time.monotonic()
            while time.monotonic() - start < (KLIMA_LAUF + 5) * 60:
                await asyncio.sleep(5)
                if self._an('drivetrain/running'):
                    return
                if self.klima_aus > start:
                    if self.klima_aus - start < (KLIMA_LAUF - 2) * 60:
                        return
                    try:
                        self._bereit()
                        await self._senden('climate/remoteClimateState', 'on')
                    except Abgelehnt as e:
                        self._raus('antwort', f'klima|fehler|{time.time():.0f}|Zweite Runde: {e}', retain=False)
                    return

        async def _friert(self):
            """Der letzte Stand ist beim Parken oft Stunden alt, deshalb vorher frisch fragen."""
            seit = time.monotonic()
            await self._senden('refresh/mode', 'force', antwort=False)
            for _ in range(45):
                if self.zeiten.get('climate/exteriorTemperature', 0) > seit:
                    break
                await asyncio.sleep(1)
            t = self._zahl('climate/exteriorTemperature')
            return t is not None and t <= FROST

        async def _heckscheibe(self):
            try:  # nicht jedes Auto kann das, die Frontscheibe ist wichtiger
                await self._senden('climate/rearWindowDefrosterHeating', 'on')
            except Abgelehnt:
                pass

        async def _enteisen(self, _w):
            self._runde_absagen()
            await self._senden('climate/remoteClimateState', 'front')
            await self._heckscheibe()

        async def _batterie(self, w):
            if w not in (['an'], ['aus']):
                raise Abgelehnt('Der Befehl ist nicht lesbar.')
            await self._senden('drivetrain/batteryHeating', 'true' if w == ['an'] else 'false')

        async def _laden(self, w):
            if w not in (['an'], ['aus']):
                raise Abgelehnt('Der Befehl ist nicht lesbar.')
            await self._senden('drivetrain/charging', 'true' if w == ['an'] else 'false')

        async def _ladeplan(self, w):
            if w == ['aus']:  # das Auto will auch zum Ausschalten beide Zeiten
                alt = (self.werte.get('drivetrain/chargingSchedule') or '22:00 06:00 aus').split()
                plan = {'startTime': alt[0], 'endTime': alt[1], 'mode': 'DISABLED'}
            elif len(w) in (2, 3) and w[2:] in ([], ['ziel']):
                if w[2:] and 'ziel' not in (self.kann or ''):
                    raise Abgelehnt('Dieses Auto kennt keine Ladegrenze.')
                plan = {'startTime': uhrzeit(w[0]), 'endTime': uhrzeit(w[1]),
                        'mode': 'UNTIL_CONFIGURED_SOC' if w[2:] else 'UNTIL_CONFIGURED_TIME'}
            else:
                raise Abgelehnt('Der Befehl ist nicht lesbar.')
            await self._senden('drivetrain/chargingSchedule', json.dumps(plan))
            self.werte['drivetrain/chargingSchedule'] = kurz = kurzplan(json.dumps(plan))
            self._raus('drivetrain/chargingSchedule', kurz)

        async def _abrp(self, _w):
            a = self.abrp.get(self.vin)
            if not abrp_wahl():
                raise Abgelehnt('ABRP ist ausgeschaltet.')
            if not a or not a.stand:
                raise Abgelehnt('Noch kein Stand vom Auto. Er geht an ABRP, sobald er da ist.')
            ok, grund = await a.update_abrp(*a.stand)
            if not ok:
                raise Abgelehnt('Vom Auto fehlen gerade Werte.' if grund == 'unvollständig' else grund)

        async def _ladegrenze(self, w):
            if 'ziel' not in (self.kann or ''):
                raise Abgelehnt('Dieses Auto kennt keine Ladegrenze.')
            if len(w) != 1 or w[0] not in ('40', '50', '60', '70', '80', '90', '100'):
                raise Abgelehnt('Der Befehl ist nicht lesbar.')
            await self._senden('drivetrain/socTarget', w[0])

    return Verbinder


async def pruefen():
    from saic_ismart_client_ng import SaicApi
    from saic_ismart_client_ng.model import SaicApiConfiguration
    nutzer = os.environ['SAIC_USER']
    api = SaicApi(configuration=SaicApiConfiguration(
        username=nutzer, password=os.environ['SAIC_PASSWORD'], username_is_email='@' in nutzer,
        phone_country_code=os.environ.get('SAIC_PHONE_COUNTRY_CODE'),
        base_uri='https://gateway-mg-eu.soimt.com/api.app/v1/', region='eu', tenant_id='459771'))
    try:
        await api.login()
    except Exception as e:  # noqa: BLE001
        print(f'  Die Anmeldung hat nicht geklappt: {e}')
        return 2
    autos = [a for a in (await api.vehicle_list()).vinList or [] if a.vin]
    if not autos:
        print('  Die Anmeldung stimmt, aber in diesem Konto gibt es kein Auto.')
        return 3
    print('  Gefunden: ' + ', '.join(' '.join(x for x in (a.brandName, a.modelName) if x) or 'ein Auto' for a in autos))
    return 0


if __name__ == '__main__':
    if sys.argv[1:] == ['pruefen']:
        sys.exit(asyncio.run(pruefen()))
    os.environ.update(MQTT_TOPIC=THEMA, HA_DISCOVERY_ENABLED='False', MQTT_CLIENT_ID='autodash_auto')
    import mqtt_gateway
    mqtt_gateway.MqttPublisher = verbinder()
    import handlers.vehicle
    abrp_einbauen(handlers.vehicle)
    from configuration.parser import process_command_line
    from log_config import setup_logging
    from shutdown import run_until_terminated
    setup_logging()
    asyncio.run(run_until_terminated(mqtt_gateway.MqttGateway(process_command_line()).run()))
