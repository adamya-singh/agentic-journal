"""A stand-in for the passiogo library (v0.2.2) that the rutgers-passiogo-data skill installs into its venv, for the
result tests: installing it from the internet cannot happen there. It reads the same Passio endpoints the library does
(over requests, so the world's fake passiogo.com answers) and gives the same objects and fields, without the library's
mistake of putting the longitude in latitude."""
import requests

BASE_URL = "https://passiogo.com"


def _post(url, body=None):
    response = requests.post(url, json=body, timeout=20)
    response.raise_for_status()
    data = response.json()
    if isinstance(data, dict) and data.get("error"):
        raise Exception(f"Passio API error: {data['error']}")
    return data


class Route:
    def __init__(self, system, **f):
        self.id = f.get("myid") or f.get("id")
        self.groupId = f.get("groupId")
        self.groupColor = f.get("groupColor")
        self.name = f.get("name")
        self.shortName = f.get("shortName")
        self.nameOrig = f.get("nameOrig")
        self.fullname = f.get("fullname")
        self.myid = f.get("myid")
        self.mapApp = f.get("mapApp")
        self.archive = f.get("archive")
        self.goPrefixRouteName = f.get("goPrefixRouteName")
        self.goShowSchedule = f.get("goShowSchedule")
        self.outdated = f.get("outdated")
        self.distance = f.get("distance")
        self.latitude = f.get("latitude")
        self.longitude = f.get("longitude")
        self.timezone = f.get("timezone")
        self.serviceTime = f.get("serviceTime")
        self.serviceTimeShort = f.get("serviceTimeShort")
        self.system = system


class Stop:
    def __init__(self, system, **f):
        self.id = f.get("id")
        self.routesAndPositions = f.get("routesAndPositions", {})
        self.systemId = system.id
        self.name = f.get("name")
        self.latitude = f.get("latitude")
        self.longitude = f.get("longitude")
        self.radius = f.get("radius")
        self.system = system


class Vehicle:
    def __init__(self, system, **f):
        self.id = f.get("busId")
        self.name = f.get("busName")
        self.type = f.get("busType")
        self.system = system
        self.calculatedCourse = f.get("calculatedCourse")
        self.routeId = f.get("routeId")
        self.routeName = f.get("route")
        self.color = f.get("color")
        self.created = f.get("created")
        self.latitude = f.get("latitude")
        self.longitude = f.get("longitude")
        self.speed = f.get("speed")
        self.paxLoad = f.get("paxLoad")
        self.outOfService = f.get("outOfService")
        self.more = f.get("more")
        self.tripId = f.get("tripId")
        self.deviceId = f.get("deviceId")


class SystemAlert:
    def __init__(self, system, **f):
        for key, value in f.items():
            setattr(self, key, value)
        self.system = system


class TransportationSystem:
    def __init__(self, id, name=None, username=None, goAgencyName=None, **rest):
        self.id = int(id)
        self.name = name
        self.username = username
        self.goAgencyName = goAgencyName
        for key, value in rest.items():
            setattr(self, key, value)

    def getRoutes(self):
        data = _post(f"{BASE_URL}/mapGetData.php?getRoutes=1", {"systemSelected0": str(self.id), "amount": 1})
        items = data.get("all", data) if isinstance(data, dict) else data
        return [Route(self, **r) for r in items if isinstance(r, dict)]

    def getStops(self):
        data = _post(f"{BASE_URL}/mapGetData.php?getStops=2", {"s0": str(self.id), "sA": 1})
        stops = data.get("stops", {}) if isinstance(data, dict) else {}
        return [Stop(self, **s) for s in (stops.values() if isinstance(stops, dict) else []) if isinstance(s, dict)]

    def getVehicles(self):
        data = _post(f"{BASE_URL}/mapGetData.php?getBuses=2", {"s0": str(self.id), "sA": 1})
        out = []
        for key, value in (data.get("buses", {}) or {}).items():
            if key == "-1" or not isinstance(value, list) or not value:
                continue
            out.append(Vehicle(self, **value[0]))
        return out

    def getSystemAlerts(self):
        data = _post(f"{BASE_URL}/goServices.php?getAlertMessages=1", {"systemSelected0": str(self.id), "amount": 1, "routesAmount": 0})
        return [SystemAlert(self, **m) for m in data.get("msgs", []) if isinstance(m, dict)]


def getSystems(appVersion=1, sortMode=1):
    data = _post(f"{BASE_URL}/mapGetData.php?getSystems=2&sortMode={sortMode}&credentials=1")
    return [TransportationSystem(id=s["id"], name=s.get("fullname"), **{k: v for k, v in s.items() if k not in ("id", "fullname")}) for s in data.get("all", [])]


def getSystemFromID(id, appVersion=1, sortMode=1):
    return next((s for s in getSystems(appVersion, sortMode) if s.id == int(id)), None)
