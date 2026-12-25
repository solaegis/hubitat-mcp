/**
 *  Bolton Bosch Automations
 *
 *  Dashboard plan implementation for Bosch Home Connect fridge-freezer:
 *  - Virtual switch ↔ Bosch mode command mirroring (eco, vacation, super, child lock)
 *  - Door-open, alarm, connectivity, and API budget notifications
 *  - Optional hub-variable setpoint writes
 *
 *  Pair with docs/dashboard-configs.yaml and docs/bosch-provisioning.yaml.
 *
 *  Copyright 2026 solaegis
 *  Licensed under MIT
 */

definition(
    name: "Bolton Bosch Automations",
    namespace: "solaegis",
    author: "solaegis",
    description: "Bosch fridge virtual switches, alerts, and API budget monitoring for Bolton dashboards",
    category: "Convenience",
    iconUrl: "",
    iconX2Url: "",
    singleInstance: true
)

preferences {
    page(name: "mainPage")
}

def mainPage() {
    dynamicPage(name: "mainPage", title: "Bolton Bosch Automations", install: true, uninstall: true) {
        section("Bosch device") {
            input "bosch", "device", title: "Bosch Home Connect Fridge Freezer",
                required: true, multiple: false
        }
        section("Virtual switches (create under Devices → Virtual → Virtual Switch)") {
            input "ecoSwitch", "capability.switch", title: "Fridge Eco Mode", required: false
            input "vacationSwitch", "capability.switch", title: "Fridge Vacation Mode", required: false
            input "superFridgeSwitch", "capability.switch", title: "Fridge Super Cooling", required: false
            input "superFreezerSwitch", "capability.switch", title: "Freezer Super Freezing", required: false
            input "childLockSwitch", "capability.switch", title: "Fridge Child Lock", required: false
            input "doorOpenAlertSwitch", "capability.switch", title: "Fridge Door Open Alert (indicator)",
                required: false, description: "App turns on when door open exceeds threshold"
        }
        section("Notifications") {
            input "email", "capability.notification", title: "Email Notification", required: false
            input "sonos", "capability.musicPlayer", title: "Optional Sonos for spoken alerts", required: false
        }
        section("Door open alert") {
            input "doorOpenMinutes", "number", title: "Minutes open before alert", required: true,
                defaultValue: 2, range: "1..30"
        }
        section("API budget & stream health") {
            input "apiRequestWarning", "number", title: "Warn when apiRequestsToday exceeds",
                required: true, defaultValue: 600, range: "100..950"
            input "streamDisconnectMinutes", "number", title: "Warn when stream disconnected (minutes)",
                required: true, defaultValue: 15, range: "5..120"
            input "healthCheckInterval", "number", title: "Health poll interval (minutes)",
                required: true, defaultValue: 15, range: "5..60"
        }
        section("Hub variable setpoints (optional — Variable Connector)") {
            input "enableVariableSetpoints", "bool", title: "Mirror hub variables to setpoint commands",
                required: false, defaultValue: false
            input "fridgeTempVariable", "string", title: "Fridge temp variable name",
                required: false, defaultValue: "fridge_target_fridge_temp"
            input "freezerTempVariable", "string", title: "Freezer temp variable name",
                required: false, defaultValue: "fridge_target_freezer_temp"
        }
        section("Logging") {
            input "logEnable", "bool", title: "Enable debug logging", required: false, defaultValue: false
        }
    }
}

def installed() {
    initialize()
}

def updated() {
    unsubscribe()
    unschedule()
    initialize()
}

def initialize() {
    logInfo "Initializing Bolton Bosch Automations"
    if (!bosch) {
        logWarn "No Bosch device configured"
        return
    }
    subscribe(bosch, "contact", contactHandler)
    subscribe(bosch, "doorAlarmRefrigerator", alarmHandler)
    subscribe(bosch, "doorAlarmFreezer", alarmHandler)
    subscribe(bosch, "temperatureAlarmFreezer", alarmHandler)
    subscribe(bosch, "commStatus", commStatusHandler)
    subscribe(bosch, "applianceConnected", applianceConnectedHandler)
    subscribe(bosch, "authStatus", authStatusHandler)
    subscribe(bosch, "ecoMode", boschEcoHandler)
    subscribe(bosch, "vacationMode", boschVacationHandler)
    subscribe(bosch, "superModeRefrigerator", boschSuperFridgeHandler)
    subscribe(bosch, "superModeFreezer", boschSuperFreezerHandler)
    subscribe(bosch, "childLock", boschChildLockHandler)

    if (ecoSwitch) subscribe(ecoSwitch, "switch", virtualEcoHandler)
    if (vacationSwitch) subscribe(vacationSwitch, "switch", virtualVacationHandler)
    if (superFridgeSwitch) subscribe(superFridgeSwitch, "switch", virtualSuperFridgeHandler)
    if (superFreezerSwitch) subscribe(superFreezerSwitch, "switch", virtualSuperFreezerHandler)
    if (childLockSwitch) subscribe(childLockSwitch, "switch", virtualChildLockHandler)

    if (enableVariableSetpoints) {
        subscribe(location, fridgeTempVariable ?: "fridge_target_fridge_temp", fridgeVarHandler)
        subscribe(location, freezerTempVariable ?: "fridge_target_freezer_temp", freezerVarHandler)
    }

    scheduleHealthPoll()

    state.apiWarningSent = state.apiWarningSent ?: false
    state.streamWarningSent = state.streamWarningSent ?: false
    state.streamDisconnectSince = state.streamDisconnectSince ?: null
    state.commOfflineDigestSent = state.commOfflineDigestSent ?: false
    state.applianceOfflineDigestSent = state.applianceOfflineDigestSent ?: false
}

// ——— Virtual switch → Bosch ———

def virtualEcoHandler(evt) { virtualSwitchHandler(evt, "ecoMode", "setEcoMode") }
def virtualVacationHandler(evt) { virtualSwitchHandler(evt, "vacationMode", "setVacationMode") }
def virtualSuperFridgeHandler(evt) { virtualSwitchHandler(evt, "superModeRefrigerator", "setSuperModeRefrigerator") }
def virtualSuperFreezerHandler(evt) { virtualSwitchHandler(evt, "superModeFreezer", "setSuperModeFreezer") }
def virtualChildLockHandler(evt) { virtualSwitchHandler(evt, "childLock", "setChildLock") }

def virtualSwitchHandler(evt, attrName, commandName) {
    if (!bosch) return
    if (state["syncing_${attrName}"]) return
    def want = evt.value == "on" ? "on" : "off"
    def current = attr(bosch, attrName)
    if (current != null && current.toString().toLowerCase() == want) {
        logDebug "Virtual ${attrName} already ${want}"
        return
    }
    try {
        bosch."${commandName}"(want)
        logInfo "Bosch ${commandName}(${want}) from virtual switch"
    } catch (Exception e) {
        logWarn "Bosch ${commandName} failed: ${e.message}"
    }
}

// ——— Bosch attribute → virtual switch ———

def boschEcoHandler(evt) { syncSwitchFromBosch(evt, ecoSwitch) }
def boschVacationHandler(evt) { syncSwitchFromBosch(evt, vacationSwitch) }
def boschSuperFridgeHandler(evt) { syncSwitchFromBosch(evt, superFridgeSwitch) }
def boschSuperFreezerHandler(evt) { syncSwitchFromBosch(evt, superFreezerSwitch) }
def boschChildLockHandler(evt) { syncSwitchFromBosch(evt, childLockSwitch) }

def syncSwitchFromBosch(evt, sw) {
    if (!sw || !evt) return
    def want = evt.value == "on" ? "on" : "off"
    def attrName = evt.name
    state["syncing_${attrName}"] = true
    try {
        if (sw.currentValue("switch") != want) {
            if (want == "on") sw.on() else sw.off()
            logDebug "Synced virtual switch to Bosch ${attrName}=${want}"
        }
    } catch (Exception e) {
        logWarn "Virtual switch sync failed: ${e.message}"
    }
    runIn(2, "clearSyncFlag", [data: [flag: "syncing_${attrName}"]])
}

def clearSyncFlag(data) {
    if (data?.flag) state.remove(data.flag)
}

// ——— Door open ———

def contactHandler(evt) {
    if (evt.value == "open") {
        def mins = (doorOpenMinutes ?: 2) as Integer
        runIn(mins * 60, "doorOpenCheck")
        logDebug "Door open — alert scheduled in ${mins} min"
    } else {
        unschedule("doorOpenCheck")
        if (doorOpenAlertSwitch) {
            try { doorOpenAlertSwitch.off() } catch (Exception ignored) { }
        }
    }
}

def doorOpenCheck() {
    if (attr(bosch, "contact") != "open") return
    if (doorOpenAlertSwitch) {
        try { doorOpenAlertSwitch.on() } catch (Exception ignored) { }
    }
    notifyUrgent("Fridge door has been open for ${doorOpenMinutes ?: 2} minutes.")
}

// ——— Alarms ———

def alarmHandler(evt) {
    if (evt.value != "Present") return
    notifyUrgent("Fridge alert: ${evt.name} is Present.")
}

// ——— Connectivity ———

def commStatusHandler(evt) {
    if (evt.value == "offline") {
        if (!state.commOfflineDigestSent) {
            notify("Bosch fridge cloud link is offline (commStatus).")
            state.commOfflineDigestSent = true
        }
    } else {
        state.commOfflineDigestSent = false
    }
}

def applianceConnectedHandler(evt) {
    def connected = evt.value == true || evt.value == "true"
    if (!connected) {
        if (!state.applianceOfflineDigestSent) {
            notify("Bosch fridge appliance is disconnected from Home Connect WiFi.")
            state.applianceOfflineDigestSent = true
        }
    } else {
        state.applianceOfflineDigestSent = false
    }
}

def authStatusHandler(evt) {
    if (evt.value == "expired") {
        notifyUrgent("Bosch Home Connect authorization expired. Open the Fridge Setup dashboard and re-pair.")
    }
}

// ——— Hub variable setpoints ———

def fridgeVarHandler(evt) {
    if (!bosch || evt.value == null) return
    try {
        def temp = evt.value as BigDecimal
        bosch.setFridgeSetpoint(temp)
        logInfo "setFridgeSetpoint(${temp}) from hub variable"
    } catch (Exception e) {
        logWarn "setFridgeSetpoint from variable failed: ${e.message}"
    }
}

def freezerVarHandler(evt) {
    if (!bosch || evt.value == null) return
    try {
        def temp = evt.value as BigDecimal
        bosch.setFreezerSetpoint(temp)
        logInfo "setFreezerSetpoint(${temp}) from hub variable"
    } catch (Exception e) {
        logWarn "setFreezerSetpoint from variable failed: ${e.message}"
    }
}

// ——— Scheduled health ———

def scheduleHealthPoll() {
    unschedule("healthCheckAndReschedule")
    def mins = (healthCheckInterval ?: 15) as Integer
    if (mins < 5) mins = 5
    runIn(mins * 60, "healthCheckAndReschedule")
}

def healthCheckAndReschedule() {
    healthCheck()
    scheduleHealthPoll()
}

def healthCheck() {
    if (!bosch) return
    checkApiBudget()
    checkStreamHealth()
}

def checkApiBudget() {
    def count = attr(bosch, "apiRequestsToday")
    if (count == null) return
    try {
        def n = count as Integer
        def limit = (apiRequestWarning ?: 600) as Integer
        if (n > limit && !state.apiWarningSent) {
            state.apiWarningSent = true
            notify("Bosch API budget warning: ${n} requests today (threshold ${limit}).")
        }
        if (n <= limit) state.apiWarningSent = false
    } catch (Exception ignored) { }
}

def checkStreamHealth() {
    def status = attr(bosch, "streamStatus")
    if (status == null) return
    if (status == "connected") {
        state.streamDisconnectSince = null
        state.streamWarningSent = false
        return
    }
    def now = now()
    if (!state.streamDisconnectSince) {
        state.streamDisconnectSince = now
        return
    }
    def needMin = (streamDisconnectMinutes ?: 15) as Integer
    def elapsedMin = ((now - (state.streamDisconnectSince as Long)) / 60000) as Integer
    if (elapsedMin >= needMin && !state.streamWarningSent) {
        state.streamWarningSent = true
        notify("Bosch event stream has been ${status} for ${elapsedMin} minutes.")
    }
}

// ——— Notifications ———

def notify(String message) {
    sendNotification(message, false)
}

def notifyUrgent(String message) {
    sendNotification(message, true)
}

def sendNotification(String message, boolean urgent) {
    if (email) {
        try {
            if (email.hasCommand("sendMessage")) {
                email.sendMessage(message)
            } else if (email.hasCommand("deviceNotification")) {
                email.deviceNotification(message)
            }
        } catch (Exception e) {
            logWarn "Email notification failed: ${e.message}"
        }
    }
    if (sonos && (urgent || location.mode != "Night")) {
        try {
            sonos.speak(message)
        } catch (Exception e1) {
            try { sonos.playTextAndRestore(message) } catch (Exception ignored) { }
        }
    }
    logInfo (urgent ? "URGENT: ${message}" : "Notify: ${message}")
}

def attr(dev, name) {
    if (!dev) return null
    try {
        return dev.currentValue(name)
    } catch (Exception e) {
        return null
    }
}

def logInfo(msg) { log.info "[BoltonBosch] ${msg}" }
def logWarn(msg) { log.warn "[BoltonBosch] ${msg}" }
def logDebug(msg) { if (logEnable) log.debug "[BoltonBosch] ${msg}" }
