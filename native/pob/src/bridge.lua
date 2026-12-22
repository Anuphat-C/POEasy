-- POEasy bridge for Path of Building (PoE2).
-- Stands in for PoB's window library (SimpleGraphic) so PoB runs with no window, then answers
-- JSON requests from POEasy. Inflate, Deflate, GetTime and print come from the host exe.
-- Written for POEasy; PoB's own files are used unchanged.

local ROOT, USER = POEASY_ROOT, POEASY_USER
package.path = "?.lua;" .. ROOT .. "/runtime/lua/?.lua;" .. ROOT .. "/runtime/lua/?/init.lua;" .. package.path
-- PoB's own native modules (lua-utf8) sit next to its lua51.dll.
package.cpath = ROOT .. "/runtime/?.dll;" .. package.cpath
arg = { }

---------------------------------------------------------------------------------------------
-- Window library stand-ins
---------------------------------------------------------------------------------------------
local callbackTable = { }
local mainObject
function runCallback(name, ...)
	if callbackTable[name] then
		return callbackTable[name](...)
	elseif mainObject and mainObject[name] then
		return mainObject[name](mainObject, ...)
	end
end
function SetCallback(name, func) callbackTable[name] = func end
function GetCallback(name) return callbackTable[name] end
function SetMainObject(obj) mainObject = obj end

local imageHandleClass = { }
imageHandleClass.__index = imageHandleClass
function NewImageHandle() return setmetatable({ }, imageHandleClass) end
function imageHandleClass:Load() self.valid = true end
function imageHandleClass:Unload() self.valid = false end
function imageHandleClass:IsValid() return self.valid end
function imageHandleClass:IsLoading() return false end
function imageHandleClass:SetLoadingPriority() end
function imageHandleClass:ImageSize() return 1, 1 end
function imageHandleClass:LoadArtRectangle() end
function imageHandleClass:LoadArtArcBand() end
function NewArtHandle() return nil end

function RenderInit() end
function GetScreenSize() return 1920, 1080 end
function GetScreenScale() return 1 end
function GetVirtualScreenSize() return 1920, 1080 end
function GetDPIScaleOverridePercent() return 0 end
function SetDPIScaleOverridePercent() end
function SetClearColor() end
function SetDrawLayer() end
function GetDrawLayer() return 0, 0 end
function SetViewport() end
function SetBlendMode() end
function SetDrawColor() end
function GetDrawColor() return 1, 1, 1, 1 end
function DrawImage() end
function DrawImageQuad() end
function DrawString() end
function DrawStringWidth() return 1 end
function DrawStringCursorIndex() return 0 end
function StripEscapes(text) return (text:gsub("%^%d", ""):gsub("%^x%x%x%x%x%x%x", "")) end
function GetAsyncCount() return 0 end
function NewFileSearch() end
function GetCloudProvider() return nil end
function SetWindowTitle() end
function GetCursorPos() return 0, 0 end
function SetCursorPos() end
function ShowCursor() end
function IsKeyDown() return false end
function Copy() end
function Paste() return "" end
function GetScriptPath() return ROOT .. "/src" end
function GetRuntimePath() return ROOT .. "/runtime" end
function GetUserPath() return USER end
function MakeDir() return true end
function RemoveDir() return true end
function SetWorkDir() end
function GetWorkDir() return ROOT .. "/src" end
function LaunchSubScript() return nil end
function AbortSubScript() end
function IsSubScriptRunning() return false end
function ConPrintf(fmt, ...) print(string.format(fmt, ...)) end
function ConPrintTable() end
function ConExecute() end
function ConClear() end
function SpawnProcess() end
function OpenURL() end
function SetProfiling() end
function Restart() end
function Exit() end
function TakeScreenshot() end

function LoadModule(fileName, ...)
	if not fileName:match("%.lua") then fileName = fileName .. ".lua" end
	local func, err = loadfile(fileName)
	if not func then error("LoadModule() error loading '" .. fileName .. "': " .. err) end
	return func(...)
end
function PCall(func, ...)
	local ret = { pcall(func, ...) }
	if ret[1] then
		table.remove(ret, 1)
		return nil, unpack(ret)
	end
	return ret[2]
end
function PLoadModule(fileName, ...)
	if not fileName:match("%.lua") then fileName = fileName .. ".lua" end
	local func, err = loadfile(fileName)
	if not func then error("PLoadModule() error loading '" .. fileName .. "': " .. err) end
	return PCall(func, ...)
end

-- PoB never goes online from POEasy: its web and update libraries are replaced with stubs.
package.preload["lcurl.safe"] = function() return nil end
package.preload["sha2"] = function() return setmetatable({ }, { __index = function() return function() error("not available") end end }) end
package.preload["socket"] = function() error("network sockets are not available") end
package.preload["lzip"] = function() error("zip files are not available") end
---------------------------------------------------------------------------------------------
-- Start PoB
---------------------------------------------------------------------------------------------
local json = require("dkjson")

dofile("Launch.lua")
-- No update checks or downloads: POEasy ships a fixed PoB version.
launch.CheckForUpdate = function() end
runCallback("OnInit")
runCallback("OnFrame")
if launch.promptMsg then
	error("Path of Building failed to start: " .. tostring(launch.promptMsg))
end
local main = launch.main
local build = main.modes["BUILD"]

---------------------------------------------------------------------------------------------
-- Helpers
---------------------------------------------------------------------------------------------
local function strip(text)
	if not text then return nil end
	return (StripEscapes(tostring(text)):gsub("^%s+", ""):gsub("%s+$", ""))
end

local function num(v)
	if type(v) ~= "number" or v ~= v or v == math.huge or v == -math.huge then return nil end
	return v
end

local function itemInfo(item)
	if not item then return nil end
	return {
		name = item.name,
		title = item.title,
		baseName = item.baseName,
		rarity = item.rarity,
		type = item.type,
	}
end

-- The key numbers POEasy shows for a build.
local SUMMARY_STATS = {
	"FullDPS", "CombinedDPS", "TotalDPS", "TotalDotDPS", "AverageHit", "Speed", "CritChance",
	"Life", "EnergyShield", "Mana", "Spirit", "Ward", "Armour", "Evasion",
	"FireResist", "ColdResist", "LightningResist", "ChaosResist", "BlockChance", "SpellBlockChance",
	"TotalEHP", "MovementSpeedMod", "Str", "Dex", "Int",
}

local function mainSkillName()
	local env = build.calcsTab.mainEnv
	local skill = env and env.player and env.player.mainSkill
	if not skill then return nil end
	local effect = skill.activeEffect
	return effect and effect.grantedEffect and effect.grantedEffect.name or nil
end

local function summary()
	local out = build.calcsTab.mainOutput or { }
	local stats = { }
	for _, key in ipairs(SUMMARY_STATS) do
		stats[key] = num(out[key])
	end
	if out.Minion then
		stats.MinionFullDPS = num(out.Minion.FullDPS)
		stats.MinionTotalDPS = num(out.Minion.TotalDPS)
	end
	local slots = { }
	for _, slot in ipairs(build.itemsTab.orderedSlots or { }) do
		local item = build.itemsTab.items[slot.selItemId]
		if item and not slot.inactive and not slot.nodeId then
			slots[#slots + 1] = { slot = slot.slotName, label = slot.label or slot.slotName, item = itemInfo(item) }
		end
	end
	return {
		name = build.buildName,
		level = build.characterLevel,
		className = build.spec and build.spec.curClassName,
		ascendancy = build.spec and build.spec.curAscendClassName ~= "None" and build.spec.curAscendClassName or nil,
		mainSkill = mainSkillName(),
		stats = stats,
		equipped = slots,
		pobVersion = launch.versionNumber,
	}
end

-- Mirrors PoB's own "Equipping this item will give you" list (Build:CompareStatList), as data.
local function compareStats(statList, actor, baseOutput, compareOutput, group, rows)
	for _, statData in ipairs(statList) do
		if statData.stat and statData.stat ~= "SkillDPS" and not statData.childStat
			and (not statData.flag or (actor and actor.mainSkill and actor.mainSkill.activeEffect.statSet.skillFlags[statData.flag])) then
			local after = compareOutput[statData.stat] or 0
			local before = baseOutput[statData.stat] or 0
			if type(after) == "number" and type(before) == "number" then
				local diff = after - before
				if statData.stat == "FullDPS" and not compareOutput[statData.stat] then diff = 0 end
				if (diff > 0.001 or diff < -0.001)
					and (not statData.condFunc or statData.condFunc(after, compareOutput) or statData.condFunc(before, baseOutput)) then
					local scale = (statData.pc or statData.mod) and 100 or 1
					local better = (statData.lowerIsBetter and diff < 0) or (not statData.lowerIsBetter and diff > 0)
					local row = {
						group = group,
						stat = statData.stat,
						label = strip(statData.label),
						diff = num(diff * scale),
						before = num(before * scale),
						after = num(after * scale),
						fmt = statData.fmt,
						better = better,
					}
					if statData.compPercent and after ~= 0 and before ~= 0 then
						row.percent = num(after / before * 100 - 100)
					end
					rows[#rows + 1] = row
				end
			end
		end
	end
end

local function compareOutputs(baseOutput, output)
	local rows = { }
	local env = build.calcsTab.mainEnv
	if env.player.mainSkill.minion and baseOutput.Minion and output.Minion then
		compareStats(build.minionDisplayStats, env.minion, baseOutput.Minion, output.Minion, "minion", rows)
	end
	compareStats(build.displayStats, env.player, baseOutput, output, "player", rows)
	return rows
end

local function parseItem(text)
	text = text:gsub("\r\n", "\n")
	local ok, item = pcall(function() return new("Item"):Item(text) end)
	if not ok then return nil, "Path of Building could not read this item: " .. tostring(item) end
	if not item or not item.base then return nil, "Path of Building does not know this item's base type" end
	pcall(function() build.itemsTab:CopyAnointsAndAugments(item, main.migrateAugments, false) end)
	return item
end

local function compareItem(text)
	local item, err = parseItem(text)
	if not item then error(err, 0) end
	local itemsTab = build.itemsTab
	itemsTab:UpdateSockets()
	local calcFunc, calcBase = build.calcsTab:GetMiscCalculator()
	local weaponSet = build.calcsTab.mainEnv and build.calcsTab.mainEnv.weaponSet or itemsTab.activeItemSet.weaponSet

	local results = { }
	if item.base.flask or item.base.charm then
		-- Flasks and charms are compared by turning them on, like PoB's tooltip does.
		local output = calcFunc(item.base.flask and { toggleFlask = item } or { toggleCharm = item })
		results[#results + 1] = { slot = item.base.flask and "Flask" or "Charm", label = item.base.flask and "Flask" or "Charm", toggle = true, rows = compareOutputs(calcBase, output) }
	else
		local slots = { }
		for slotName, slot in pairs(itemsTab.slots) do
			if itemsTab:IsItemValidForSlot(item, slotName) and not slot.inactive
				and (not slot.weaponSet or slot.weaponSet == weaponSet) and (slot.weaponSet or slot.shown()) then
				slots[#slots + 1] = slot
			end
		end
		table.sort(slots, function(a, b) return (a.label or a.slotName) < (b.label or b.slotName) end)
		for _, slot in ipairs(slots) do
			local current = itemsTab.items[slot.selItemId]
			local output = calcFunc({ repSlotName = slot.slotName, repItem = item })
			results[#results + 1] = {
				slot = slot.slotName,
				label = slot.label or slot.slotName,
				replacing = itemInfo(current),
				rows = compareOutputs(calcBase, output),
			}
		end
	end
	return {
		item = itemInfo(item),
		slots = results,
		mainSkill = mainSkillName(),
	}
end

---------------------------------------------------------------------------------------------
-- Requests
---------------------------------------------------------------------------------------------
local loaded = false
local handlers = { }

function handlers.ping()
	return { pobVersion = launch.versionNumber, loaded = loaded }
end

function handlers.load(req)
	if type(req.xml) ~= "string" or req.xml == "" then error("no build given", 0) end
	main:SetMode("BUILD", false, req.name or "Build", req.xml)
	runCallback("OnFrame")
	build = main.modes["BUILD"]
	if not build.calcsTab or not build.calcsTab.mainOutput then
		loaded = false
		error("Path of Building could not open this build", 0)
	end
	loaded = true
	return summary()
end

function handlers.summary()
	if not loaded then error("no build loaded", 0) end
	return summary()
end

function handlers.compare(req)
	if not loaded then error("no build loaded", 0) end
	if type(req.item) ~= "string" or req.item == "" then error("no item given", 0) end
	return compareItem(req.item)
end

function poeasy_handle(line)
	local req, _, err = json.decode(line)
	if type(req) ~= "table" then
		return json.encode({ ok = false, error = "bad request: " .. tostring(err) })
	end
	local handler = handlers[req.cmd]
	if not handler then
		return json.encode({ id = req.id, ok = false, error = "unknown command " .. tostring(req.cmd) })
	end
	local started = GetTime()
	local ok, result = xpcall(handler, function(e)
		if type(e) == "string" and e:find("\n") == nil then
			return e .. "\n" .. debug.traceback("", 2)
		end
		return tostring(e)
	end, req)
	if not ok then
		local message = tostring(result)
		io.stderr:write("[bridge] ", message, "\n")
		return json.encode({ id = req.id, ok = false, error = message:match("^[^\n]*") })
	end
	result = result or { }
	result.id = req.id
	result.ok = true
	result.ms = GetTime() - started
	return json.encode(result)
end
