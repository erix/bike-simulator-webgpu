# The smart bike over the home network, for the page: browsers cannot open the plain TCP connection it speaks,
# so serve.py does, and the page asks /bike a few times a second.
#
# Wahoo Direct Connect: the bike announces itself with Bonjour and carries its Bluetooth services over TCP.
# Wahoo publishes no description; the frames follow github.com/elfrances/wahoo-fitness-tnp, as the Unreal
# version's NetTrainerLink.cpp does. A frame is: version 1, kind, sequence, result (0 is fine), length (2 bytes,
# big end first), payload. One command at a time, flat on the way out.
import os, re, select, socket, struct, subprocess, threading, time

SERVICE_TYPE = '_wahoo-fitness-tnp._tcp'
ASK_SERVICES, ASK_CHARACTERISTICS, WRITE, SUBSCRIBE, NOTIFY = 1, 2, 4, 5, 6
FTMS, CPS, BIKE_DATA, CONTROL, POWER_DATA = 0x1826, 0x1818, 0x2AD2, 0x2AD9, 0x2A63
QUIET, GONE = 5, 30  # seconds without the page: go flat, then let the bike go


def uuid(n):
    return struct.pack('>I', n) + bytes.fromhex('00001000800000805f9b34fb')


def parse_bike_data(v):
    flags, o, out = struct.unpack_from('<H', v)[0], 2, {}
    for bit, size, name in ((0, 2, None), (2, 2, None), (4, 2, 'cadence'), (8, 2, None), (16, 3, None), (32, 2, None), (64, 2, 'power')):
        present = not flags & 1 if bit == 0 else flags & bit
        if not present:
            continue
        if name and o + size <= len(v):
            out[name] = struct.unpack_from('<H', v, o)[0] / 2 if name == 'cadence' else struct.unpack_from('<h', v, o)[0]
        o += size
    return out


def output_of(args, seconds, until):
    """What a command prints, up to the first line that matches."""
    p = subprocess.Popen(args, stdout=subprocess.PIPE)
    text, end = b'', time.time() + seconds
    try:
        while time.time() < end:
            if select.select([p.stdout], [], [], 0.2)[0]:
                text += os.read(p.stdout.fileno(), 4096)
                found = re.search(until, text.decode('utf8', 'replace'))
                if found:
                    return found
    finally:
        p.kill()
        p.wait()


def find():
    """(name, host, port) of the bike; BIKE_ADDR=host:port names one directly, for tests."""
    if os.environ.get('BIKE_ADDR'):
        host, port = os.environ['BIKE_ADDR'].rsplit(':', 1)
        return 'the test bike', host, int(port)
    name = output_of(['dns-sd', '-B', SERVICE_TYPE, 'local.'], 4, r' Add .*_tcp\.\s+((?:KICKR|Wahoo)[^\n]*?)\s*\n')
    if not name:
        return None
    where = output_of(['dns-sd', '-L', name.group(1), SERVICE_TYPE, 'local.'], 5, r'can be reached at (\S+?):(\d+)')
    return where and (name.group(1), where.group(1), int(where.group(2)))


class Bike:
    def __init__(self):
        self.lock = threading.Lock()
        self.wanted, self.owner, self.seen, self.grade = False, None, 0.0, 0.0
        self.status, self.connected, self.control = 'Not connected', False, False
        self.power, self.cadence, self.data_at = 0, 0, 0.0
        self.thread = None
        self.noted = 0.0

    def request(self, ask):
        """One call from a page: {client, connect, disconnect, grade}."""
        with self.lock:
            if ask.get('connect'):
                self.owner, self.wanted, self.seen, self.grade = ask.get('client'), True, time.time(), 0.0
                if not (self.thread and self.thread.is_alive()):
                    self.thread = threading.Thread(target=self.run, daemon=True)
                    self.thread.start()
            mine = ask.get('client') == self.owner and self.owner is not None
            if mine:
                self.seen = time.time()
                if isinstance(ask.get('grade'), (int, float)):
                    self.grade = max(-20.0, min(20.0, float(ask['grade'])))
                if self.connected and self.seen - self.noted >= 5:  # for finding faults afterwards
                    self.noted = self.seen
                    print('bike: %s W %s rpm, slope %.1f%%, page %s' % (self.power, self.cadence, self.grade, ask.get('ride')), flush=True)
                if ask.get('disconnect'):
                    self.wanted, self.status = False, 'Disconnecting'
            fresh = time.time() - self.data_at < 3
            return {'mine': mine, 'wanted': self.wanted, 'status': self.status, 'connected': self.connected, 'control': self.control,
                    'power': self.power if fresh else 0, 'cadence': self.cadence if fresh else 0}

    def say(self, status):
        with self.lock:
            if self.status != status:
                print('bike:', status, flush=True)
            self.status = status

    def keep_wanting(self):
        with self.lock:
            if self.wanted and time.time() - self.seen > GONE:
                self.wanted = False
            return self.wanted

    def run(self):
        while self.keep_wanting():
            self.say('Looking for your bike on the network')
            try:
                found = find()
                if found:
                    Link(self, *found).ride()
                else:
                    self.say('No bike found on the network. Is it awake, and not held by another app?')
            except OSError as e:
                self.say('Bike connection lost: %s' % e)
            with self.lock:
                self.connected = self.control = False
            if self.keep_wanting():
                time.sleep(2)
        self.say('Not connected')


class Link:
    def __init__(self, bike, name, host, port):
        self.bike, self.name, self.host, self.port = bike, name, host, port
        self.sequence, self.buffer, self.service, self.data_id, self.has_control_point = 0, b'', 0, 0, False
        self.waiting, self.sent_at, self.sent_grade, self.heard = None, 0.0, None, time.time()

    def send(self, kind, payload=b''):
        self.sequence = (self.sequence + 1) & 255
        self.socket.sendall(struct.pack('>BBBBH', 1, kind, self.sequence, 0, len(payload)) + payload)

    def command(self, data):
        self.waiting, self.sent_at = data[0], time.time()
        self.send(WRITE, uuid(CONTROL) + data)

    def set_grade(self, grade):
        self.sent_grade = grade
        # wind 0, gradient in 0.01 %, rolling resistance 0.004, air drag 0.51 kg/m
        self.command(struct.pack('<BhhBB', 0x11, 0, round(grade * 100), 40, 51))

    def ride(self):
        self.bike.say('Connecting to ' + self.name)
        with socket.create_connection((self.host, self.port), timeout=5) as self.socket:
            self.send(ASK_SERVICES)
            while self.bike.keep_wanting() and time.time() - self.heard < 10:
                self.receive(0.05)
                self.steer()
            if self.bike.control:  # leave it flat
                self.waiting = None
                self.set_grade(0.0)
                end = time.time() + 0.5
                while self.waiting is not None and time.time() < end:
                    self.receive(0.05)

    def steer(self):
        b = self.bike
        if not b.control or (self.waiting is not None and time.time() - self.sent_at < 3):
            return
        with b.lock:
            want = b.grade if time.time() - b.seen < QUIET else 0.0
        last = self.sent_grade
        if last is None or (time.time() - self.sent_at >= 0.9 and (abs(want - last) >= 0.2 or (want == 0 and last != 0))):
            self.set_grade(want)

    def receive(self, seconds):
        if select.select([self.socket], [], [], seconds)[0]:
            chunk = self.socket.recv(4096)
            if not chunk:
                raise OSError('the bike closed it')
            self.buffer += chunk
        while len(self.buffer) >= 6:
            version, kind, _, result, length = struct.unpack_from('>BBBBH', self.buffer)
            if version != 1:
                raise OSError('not the expected protocol')
            if len(self.buffer) < 6 + length:
                break
            body, self.buffer = self.buffer[6:6 + length], self.buffer[6 + length:]
            self.handle(kind, result, body)

    # one request leads to the next: services, their characteristics, then the data, then control
    def handle(self, kind, result, body):
        b = self.bike
        if kind == NOTIFY:
            return self.value(body)
        if result:
            print('bike: request', kind, 'answered with error', result, flush=True)
            if kind == WRITE:
                self.waiting = None
            return
        if kind == ASK_SERVICES:
            have = {body[i:i + 16] for i in range(0, len(body) - 15, 16)}
            self.service = FTMS if uuid(FTMS) in have else CPS if uuid(CPS) in have else 0
            if not self.service:
                raise OSError('this device is not a bike')
            self.send(ASK_CHARACTERISTICS, uuid(self.service))
        elif kind == ASK_CHARACTERISTICS:
            have = {body[i:i + 16] for i in range(16, len(body) - 16, 17)}
            wanted = BIKE_DATA if self.service == FTMS else POWER_DATA
            self.has_control_point = self.service == FTMS and uuid(CONTROL) in have
            if uuid(wanted) not in have:
                raise OSError('this device sends no bike data')
            self.data_id = wanted
            self.send(SUBSCRIBE, uuid(wanted) + b'\x01')
        elif kind == SUBSCRIBE and len(body) >= 16:
            if body[:16] == uuid(CONTROL):
                return self.command(b'\x00')  # ask for control
            with b.lock:
                b.connected = True
            b.say(self.name + ': power only, no gradient control')
            if self.has_control_point:
                self.send(SUBSCRIBE, uuid(CONTROL) + b'\x01')

    def value(self, body):
        b, which, data = self.bike, body[:16], body[16:]
        if which == uuid(CONTROL):
            if len(data) < 3 or data[0] != 0x80 or data[1] != self.waiting:
                return
            self.waiting = None
            if data[1] == 0x00 and data[2] == 1:
                self.command(b'\x07')  # start
            elif data[1] == 0x07:
                with b.lock:
                    b.control = True
                b.say(self.name + ': power and gradient control')
            elif data[2] != 1:
                print('bike: command', data[1], 'refused with code', data[2], flush=True)
            return
        if which == uuid(BIKE_DATA):
            d = parse_bike_data(data)
        elif which == uuid(POWER_DATA) and len(data) >= 4:
            d = {'power': struct.unpack_from('<h', data, 2)[0]}
        else:
            return
        self.heard = time.time()
        with b.lock:
            b.power, b.cadence, b.data_at = d.get('power', b.power), d.get('cadence', b.cadence), self.heard
