"""Verbindet einen MG über iSMART mit FHEM, nur lesend.

Startet das Programm saic-python-mqtt-gateway und schränkt es ein:
  - An FHEM gehen nur die Werte aus WERTE, ohne Kontoname und Fahrgestellnummer.
  - Vom MQTT-Server wird nur "aktualisieren" angenommen, höchstens alle zehn Minuten.
    Aufschließen, Klima und alles andere ist von dort aus nicht möglich. Der MQTT-Server
    im Heimnetz hat oft kein Passwort.
Aufruf:  autodash_auto.py           Dauerbetrieb
         autodash_auto.py pruefen   Anmeldung prüfen und Autos nennen
"""
import asyncio
import os
import sys
import time

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'gateway'))

THEMA = 'autodash/auto'
ABSTAND = 600
WERTE = {
    'drivetrain/soc', 'drivetrain/range', 'drivetrain/mileage', 'drivetrain/charging',
    'drivetrain/chargerConnected', 'drivetrain/remainingChargingTime', 'drivetrain/running',
    'drivetrain/auxiliaryBatteryVoltage', 'climate/interiorTemperature', 'doors/locked',
    'doors/driver', 'doors/passenger', 'doors/rearLeft', 'doors/rearRight', 'doors/boot', 'doors/bonnet',
    'windows/driver', 'windows/passenger', 'windows/rearLeft', 'windows/rearRight', 'windows/sunRoof',
    'location/latitude', 'location/longitude', 'refresh/lastVehicleState', 'info/model', 'available',
}


def verbinder():
    from publisher.mqtt_publisher import MqttPublisher

    class Verbinder(MqttPublisher):
        vin = None
        letzte = -ABSTAND

        # Ersetzt die einzige Stelle, an der das Programm etwas sendet
        def _MqttPublisher__publish(self, topic, payload, *, retain=True, qos=0):
            teile = topic.split('/vehicles/', 1)
            if len(teile) == 2:
                vin, _, name = teile[1].partition('/')
                if name not in WERTE:
                    return
                if self.vin is None:
                    self.vin = vin
                if vin != self.vin:  # bei mehreren Autos das erste
                    return
            elif topic == f'{THEMA}/_internal/lwt':
                name = '_internal/lwt'  # hier meldet der MQTT-Server auch einen Ausfall
            elif topic.endswith('/account/lastLogin'):
                name, payload = 'anmeldung', 'ok'
            elif topic.endswith('/account/lastLoginError'):
                name, payload = 'anmeldung', 'fehler'
            else:
                return
            self._MqttPublisher__background_tasks.spawn(
                self._MqttPublisher__async_publish(f'{THEMA}/{name}', payload, retain=retain, qos=qos), name=name)

        # Statt aller Befehle nur einen annehmen
        async def _MqttPublisher__enable_commands(self):
            if self.client and self.is_connected():
                await self.client.subscribe(f'{THEMA}/aktualisieren')

        async def _on_message(self, _client, topic, payload, _qos, retained):
            jetzt = time.monotonic()
            if topic != f'{THEMA}/aktualisieren' or retained or not self.vin or jetzt - self.letzte < ABSTAND:
                return
            self.letzte = jetzt
            await self.command_listener.on_mqtt_command_received(
                vin=self.vin, topic=f'{self.get_mqtt_account_prefix()}/vehicles/{self.vin}/refresh/mode/set', payload='force')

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
    from configuration.parser import process_command_line
    from log_config import setup_logging
    from shutdown import run_until_terminated
    setup_logging()
    asyncio.run(run_until_terminated(mqtt_gateway.MqttGateway(process_command_line()).run()))
