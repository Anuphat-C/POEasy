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

local itemDetail -- defined with the build details below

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
	-- Compare the item exactly as copied: no runes or anoints carried over from the gear worn now.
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
		detail = itemDetail(item, 1),
		slots = results,
		mainSkill = mainSkillName(),
	}
end

---------------------------------------------------------------------------------------------
-- Build details: gear and jewels with their mods, skills, passives and PoB's stat sheet
---------------------------------------------------------------------------------------------
-- PoB colour codes ("^xRRGGBB" or "^1".."^9") as CSS colours.
local SHORT_COLORS = { ["1"] = "#EB0000", ["2"] = "#00FF00", ["3"] = "#4040FF", ["4"] = "#FFFF00", ["5"] = "#AA00FF", ["6"] = "#00FFFF", ["7"] = "#FFFFFF", ["8"] = "#999999", ["9"] = "#C0C0C0" }
local function cssColor(code)
	if type(code) ~= "string" then return nil end
	local hex = code:match("^%^x(%x%x%x%x%x%x)")
	if hex then return "#" .. hex:upper() end
	local short = code:match("^%^(%d)")
	return short and SHORT_COLORS[short] or nil
end

local function modLines(item)
	local out = { }
	local kinds = { { "enchant", item.enchantModLines }, { "rune", item.runeModLines }, { "implicit", item.implicitModLines }, { "explicit", item.explicitModLines } }
	for _, entry in ipairs(kinds) do
		for _, modLine in ipairs(entry[2] or { }) do
			if item:GetModLineVariantCount(modLine) > 0 then
				local line = itemLib.formatModLine(modLine)
				if line then
					out[#out + 1] = {
						kind = entry[1],
						text = strip(line),
						crafted = modLine.crafted or nil,
						fractured = modLine.fractured or nil,
						desecrated = modLine.desecrated or nil,
						mutated = modLine.mutated or nil,
						unsupported = (modLine.extra and true) or nil,
					}
				end
			end
		end
	end
	return out
end

local function prop(list, label, value, augmented)
	list[#list + 1] = { label = label, value = value, augmented = augmented or nil }
end

local function itemProperties(item, slotNum)
	local list = { }
	local base = item.base
	if item.quality and item.quality > 0 then prop(list, "Quality", string.format("+%d%%", item.quality), true) end
	if item.spiritValue then prop(list, "Spirit", tostring(item.spiritValue), item.spiritValue ~= base.spirit) end
	if item.charmLimit then prop(list, "Charm Slots", tostring(item.charmLimit), item.charmLimit ~= base.charmLimit) end
	if base.weapon and item.weaponData then
		local w = item.weaponData[slotNum or 1] or item.weaponData[1]
		if w then
			if w.PhysicalDPS then prop(list, "Physical Damage", string.format("%d-%d", w.PhysicalMin, w.PhysicalMax), true) end
			for _, var in ipairs({ "Fire", "Cold", "Lightning", "Chaos" }) do
				if w[var .. "DPS"] then prop(list, var .. " Damage", string.format("%d-%d", w[var .. "Min"], w[var .. "Max"]), true) end
			end
			if w.TotalDPS then prop(list, "Total DPS", string.format("%.1f", w.TotalDPS), true) end
			if w.CritChance then prop(list, "Critical Hit Chance", string.format("%.2f%%", w.CritChance), w.CritChance ~= base.weapon.CritChanceBase) end
			if w.AttackRate then prop(list, "Attacks per Second", string.format("%.2f", w.AttackRate), w.AttackRate ~= base.weapon.AttackRateBase) end
			if w.ReloadTime then prop(list, "Reload Time", string.format("%.2f", w.ReloadTime), w.ReloadTime ~= base.weapon.ReloadTimeBase) end
		end
	elseif base.armour and item.armourData then
		local a = item.armourData
		local level = build.characterLevel
		if base.armour.BlockChance and (a.BlockChance or 0) > 0 then prop(list, "Chance to Block", string.format("%d%%", a.BlockChance), a.BlockChance ~= base.armour.BlockChance) end
		for _, entry in ipairs({ { "Armour", "Armour" }, { "Evasion", "Evasion Rating" }, { "EnergyShield", "Energy Shield" }, { "Ward", "Runic Ward" } }) do
			local ok, value = pcall(item.GetArmourDataValue, item, entry[1], level)
			if ok and type(value) == "number" and value > 0 then
				prop(list, entry[2], tostring(math.floor(value + 0.5)), value ~= a[entry[1] .. "Base"])
			end
		end
	elseif base.flask and item.flaskData then
		local f = item.flaskData
		if f.lifeTotal then prop(list, "Recovers Life", string.format("%d over %.1fs", f.lifeTotal, f.duration or 0), true) end
		if f.manaTotal then prop(list, "Recovers Mana", string.format("%d over %.1fs", f.manaTotal, f.duration or 0), true) end
		if f.chargesUsed then prop(list, "Charges", string.format("%d of %d per use", f.chargesUsed, f.chargesMax or 0)) end
	elseif base.charm and item.charmData then
		local c = item.charmData
		if c.duration then prop(list, "Lasts", string.format("%.2fs", c.duration), c.duration ~= base.charm.duration) end
		if c.chargesUsed then prop(list, "Charges", string.format("%d of %d per use", c.chargesUsed, c.chargesMax or 0)) end
	elseif item.type == "Jewel" then
		if item.limit then prop(list, "Limited to", tostring(item.limit)) end
		if item.jewelRadiusLabel then prop(list, "Radius", item.jewelRadiusLabel) end
	end
	return list
end

function itemDetail(item, slotNum)
	if not item then return nil end
	local info = itemInfo(item)
	if not item.base then
		info.unsupported = true
		return info
	end
	info.baseType = item.base.weapon and build.data.weaponTypeInfo[item.base.type] and build.data.weaponTypeInfo[item.base.type].label or item.base.type
	info.itemLevel = item.itemLevel
	info.quality = item.quality
	info.corrupted = item.corrupted or nil
	info.properties = itemProperties(item, slotNum)
	local req = item.requirements or { }
	info.requires = {
		level = num(req.level) and req.level > 0 and req.level or nil,
		str = num(req.strMod or req.str), dex = num(req.dexMod or req.dex), int = num(req.intMod or req.int),
	}
	info.mods = modLines(item)
	return info
end

-- PoB's left-hand stat list (Build:AddDisplayStatList), as data. Each row has the raw value so
-- POEasy can compare two sheets.
local function statSheet(statList, actor, group)
	local rows = { }
	local output = actor and actor.output
	if not output then return rows end
	local function sep()
		if rows[#rows] and not rows[#rows].sep then rows[#rows + 1] = { sep = true, group = group } end
	end
	for _, statData in ipairs(statList) do
		if not statData.flag or actor.mainSkill.activeEffect.statSet.skillFlags[statData.flag] then
			if statData.stat then
				local statVal = output[statData.stat]
				if statVal and statData.childStat and type(statVal) == "table" then statVal = statVal[statData.childStat] end
				if statVal and ((statData.condFunc and statData.condFunc(statVal, output)) or (not statData.condFunc and statVal ~= 0)) then
					if statData.stat == "SkillDPS" then
						for _, skillData in ipairs(type(statVal) == "table" and statVal or { }) do
							local count = skillData.count or 1
							rows[#rows + 1] = {
								group = group, key = "SkillDPS|" .. tostring(skillData.name), stat = "SkillDPS",
								label = (count ~= 1 and string.format("%gx ", count) or "") .. tostring(skillData.name),
								value = num(skillData.dps * count), text = strip(build:FormatStat({ fmt = "1.f" }, skillData.dps * count)),
								fmt = ".1f", skill = true,
							}
						end
					elseif not statData.hideStat and type(statVal) == "number" then
						local overCap = output[statData.overCapStat]
						local text = strip(build:FormatStat(statData, statVal, overCap))
						if statData.suffix and (not statData.suffixCondFunc or statData.suffixCondFunc(statVal, output)) then
							local suffix = statData.suffix
							if type(suffix) == "function" then suffix = suffix(statVal, output) end
							if suffix then text = text .. " (" .. strip(suffix) .. ")" end
						end
						local warn = output[statData.stat .. "Warning"] or (statData.warnFunc and statData.warnFunc(statVal, output) and statData.warnColor)
						rows[#rows + 1] = {
							group = group, key = statData.stat .. "|" .. strip(statData.label), stat = statData.stat,
							label = strip(statData.label), text = text,
							value = num(statVal * ((statData.pc or statData.mod) and 100 or 1) - (statData.mod and 100 or 0)),
							fmt = statData.fmt, color = cssColor(statData.color),
							lowerIsBetter = statData.lowerIsBetter or nil, warn = warn and true or nil,
						}
					end
				end
			elseif statData.label and statData.condFunc and statData.condFunc(output) then
				rows[#rows + 1] = {
					group = group, key = "label|" .. strip(statData.label), label = strip(statData.label),
					text = tostring(output[statData.labelStat]) .. "% (" .. tostring(statData.val) .. ")",
					value = num(output[statData.labelStat]), color = cssColor(statData.color),
				}
			else
				sep()
			end
		end
	end
	while rows[#rows] and rows[#rows].sep do rows[#rows] = nil end
	return rows
end

local function warnings(statList, actor)
	local list, seen = { }, { }
	local output = actor and actor.output
	if not output then return list end
	for _, statData in ipairs(statList) do
		if statData.stat and statData.warnFunc and (not statData.flag or actor.mainSkill.activeEffect.statSet.skillFlags[statData.flag]) then
			local v = output[statData.stat]
			if v and ((statData.condFunc and statData.condFunc(v, output)) or not statData.condFunc) then
				local ok, text = pcall(statData.warnFunc, v, output)
				if ok and type(text) == "string" and not seen[text] then
					seen[text] = true
					list[#list + 1] = strip(text)
				end
			end
		end
	end
	return list
end

local function fullSheet()
	local env = build.calcsTab.mainEnv
	local rows = { }
	if env.player.mainSkill and env.player.mainSkill.minion and env.minion then
		for _, row in ipairs(statSheet(build.minionDisplayStats, env.minion, "minion")) do rows[#rows + 1] = row end
	end
	for _, row in ipairs(statSheet(build.displayStats, env.player, "player")) do rows[#rows + 1] = row end
	return rows
end

local function skills()
	local list = { }
	local mainIndex = build.mainSocketGroup
	for index, group in ipairs(build.skillsTab.socketGroupList or { }) do
		local gems = { }
		for _, gem in ipairs(group.gemList or { }) do
			local gemData = gem.gemData
			local name = (gemData and gemData.name) or gem.nameSpec
			if name and name ~= "" then
				gems[#gems + 1] = {
					name = name,
					level = gem.level, quality = gem.quality,
					support = (gemData and gemData.grantedEffect and gemData.grantedEffect.support) or nil,
					enabled = gem.enabled ~= false,
				}
			end
		end
		if #gems > 0 then
			list[#list + 1] = {
				label = group.label ~= "" and group.label or nil,
				slot = group.slot, source = group.source and strip(group.source) or nil,
				enabled = group.enabled ~= false,
				main = index == mainIndex or nil,
				gems = gems,
			}
		end
	end
	return list
end

local function passives()
	local spec = build.spec
	if not spec then return nil end
	local used, ascUsed = spec:CountAllocNodes()
	local keystones = { }
	for _, node in pairs(spec.allocNodes or { }) do
		if node.type == "Keystone" then keystones[#keystones + 1] = node.dn or node.name end
	end
	table.sort(keystones)
	return { used = used, ascendancy = ascUsed, keystones = keystones }
end

-- The passive tree as data for drawing: every node of the main tree and the build's own
-- ascendancy, with its position, kind, stats and whether the build has it, plus the links.
-- Links on an orbit carry the orbit radius and its side, so they can be drawn as arcs.
-- The passive's art path under Art/2DArt/SkillIcons in the current game files, e.g.
-- "passives/KeystoneBloodMagic" or "passives/DeadEye/DeadeyeTailwind". Only for the bigger passives.
local function treeIcon(node)
	if node.type ~= "Notable" and node.type ~= "Keystone" and not node.ascendancyName then return nil end
	return type(node.icon) == "string" and node.icon:match("SkillIcons/(.+)%.dds$") or nil
end
local TREE_KIND = { Normal = "n", Notable = "N", Keystone = "K", Socket = "J", ClassStart = "C", AscendClassStart = "A", Mastery = "M" }
local function passiveTree()
	local spec = build.spec
	if not spec then error("no passive tree in this build", 0) end
	local tree = spec.tree
	local asc = spec.curAscendClassBaseName
	local function shown(node)
		return node and node.x and node.type ~= "OnlyImage" and (not node.ascendancyName or node.ascendancyName == asc)
	end
	local nodes, links = { }, { }
	for id, node in pairs(spec.nodes) do
		if shown(node) then
			local entry = {
				id = id, x = math.floor(node.x + 0.5), y = math.floor(node.y + 0.5),
				k = TREE_KIND[node.type] or "n", n = node.dn or node.name,
				s = node.sd or { },
				a = spec.allocNodes[id] and 1 or nil,
				w = (node.allocMode and node.allocMode ~= 0) and node.allocMode or nil,
				asc = node.ascendancyName and true or nil,
				i = treeIcon(node),
			}
			local jewelId = spec.jewels and spec.jewels[id]
			local jewel = jewelId and build.itemsTab.items[jewelId]
			if jewel then entry.j = jewel.title or jewel.name end
			nodes[#nodes + 1] = entry
		end
	end
	for id, node in pairs(tree.nodes) do
		for _, c in pairs(node.connections or { }) do
			local other = tree.nodes[c.id]
			if other and c.id ~= id and shown(spec.nodes[id]) and shown(spec.nodes[c.id])
				and node.ascendancyName == other.ascendancyName and not node.classesStart and not other.classesStart then
				local r = c.orbit ~= 0 and tree.orbitRadii[math.abs(c.orbit) + 1]
				links[#links + 1] = { id, c.id, r and math.floor(r * tree.scaleImage + 0.5) or nil, r and (c.orbit > 0 and 1 or -1) or nil }
			end
		end
	end
	local used, ascUsed = spec:CountAllocNodes()
	return {
		className = spec.curClassName, ascendancy = spec.curAscendClassName,
		used = used, ascendancyUsed = ascUsed,
		nodes = nodes, links = links,
	}
end

local function gearAndJewels()
	local itemsTab = build.itemsTab
	local gear, jewels = { }, { }
	for _, slot in ipairs(itemsTab.orderedSlots or { }) do
		local item = itemsTab.items[slot.selItemId]
		if item then
			if slot.nodeId then
				local node = build.spec and build.spec.nodes[slot.nodeId]
				if node and build.spec.allocNodes[slot.nodeId] then
					jewels[#jewels + 1] = { slot = slot.slotName, label = slot.label or slot.slotName, nodeId = slot.nodeId, item = itemDetail(item, 1) }
				end
			else
				gear[#gear + 1] = {
					slot = slot.slotName, label = slot.label or slot.slotName,
					inactive = (slot.inactive and true) or nil, weaponSet = slot.weaponSet,
					item = itemDetail(item, slot.slotNum),
				}
			end
		end
	end
	return gear, jewels
end

local function details()
	local gear, jewels = gearAndJewels()
	local env = build.calcsTab.mainEnv
	local warns = warnings(build.displayStats, env.player)
	return {
		gear = gear,
		jewels = jewels,
		skills = skills(),
		passives = passives(),
		sheet = fullSheet(),
		warnings = warns,
		weaponSet = env.weaponSet or 1,
	}
end

-- What the build would lose and gain if the item in a slot were taken off.
local function removeFromSlot(slotName)
	local itemsTab = build.itemsTab
	local slot = itemsTab.slots[slotName]
	if not slot then error("no such slot: " .. tostring(slotName), 0) end
	local item = itemsTab.items[slot.selItemId]
	if not item then error("nothing is equipped in " .. tostring(slot.label or slotName), 0) end
	itemsTab:UpdateSockets()
	local calcFunc, calcBase = build.calcsTab:GetMiscCalculator()
	local output
	if item.base and item.base.flask and build.calcsTab.mainEnv.flasks[item] then
		output = calcFunc({ toggleFlask = item })
	elseif item.base and item.base.charm and build.calcsTab.mainEnv.charms[item] then
		output = calcFunc({ toggleCharm = item })
	else
		output = calcFunc({ repSlotName = slotName, repItem = nil })
	end
	return { slot = slotName, label = slot.label or slotName, item = itemInfo(item), rows = compareOutputs(calcBase, output) }
end

---------------------------------------------------------------------------------------------
-- Trying gear on: items worn only in here, never written to the player's build file
---------------------------------------------------------------------------------------------
-- What is being tried, by slot name: { id = item id }. `real` holds the item id every slot had
-- when the build was loaded, so the player's own gear can always be put back.
local trial, real = { }, nil
local wearing = "real"
-- The choices the Calcs numbers on hand were worked out with; nil when they must be worked out anew.
local calcsKey

local function resetTrial()
	trial, real, wearing = { }, nil, "real"
end

-- Puts the asked-for gear on ("real" or "trial") and lets PoB work the build out again.
local function dress(which, force)
	if not next(trial) and not force then which = "real" end
	if which == wearing and not force then return end
	local itemsTab = build.itemsTab
	for slotName, slot in pairs(itemsTab.slots) do
		if not slot.nodeId and real[slotName] then
			local try = which == "trial" and trial[slotName]
			slot:SetSelItemId(try and try.id or real[slotName])
		end
	end
	-- PoB empties slots whose item cannot stay, such as a shield next to a new bow.
	itemsTab:PopulateSlots()
	wearing = which
	-- Skills granted by items come and go with them, which moves the others in the list.
	calcsKey = nil
	build.buildFlag = true
	runCallback("OnFrame")
end

local function tryOn(slotName, text)
	local itemsTab = build.itemsTab
	local slot = itemsTab.slots[slotName]
	if not slot or slot.nodeId then error("no such slot: " .. tostring(slotName), 0) end
	local item, err = parseItem(text)
	if not item then error(err, 0) end
	if not real then
		real = { }
		for name, s in pairs(itemsTab.slots) do
			if not s.nodeId then real[name] = s.selItemId end
		end
	end
	dress("trial")
	if not itemsTab:IsItemValidForSlot(item, slotName) then
		error("This item does not go in " .. tostring(slot.label or slotName) .. " with the gear this build wears", 0)
	end
	itemsTab:AddItem(item, true)
	trial[slotName] = { id = item.id }
	dress("trial", true)
	-- Something tried earlier may have lost its place (an off hand next to a two-handed weapon).
	for name, t in pairs(trial) do
		if itemsTab.slots[name].selItemId ~= t.id then trial[name] = nil end
	end
end

-- The build as it now stands, for the Build page.
local function dressed()
	local slots = { }
	for name in pairs(trial) do slots[#slots + 1] = name end
	table.sort(slots)
	return { summary = summary(), details = details(), slots = slots }
end

---------------------------------------------------------------------------------------------
-- Calcs: PoB's Calcs tab as data. PoB's own section list, formats and breakdown control are used,
-- so the numbers and where they come from are the ones Path of Building shows.
---------------------------------------------------------------------------------------------
local CALC_MODES = { UNBUFFED = true, BUFFED = true, COMBAT = true, EFFECTIVE = true }

local function clampIndex(value, count, fallback)
	value = math.floor(tonumber(value) or fallback or 1)
	return math.max(1, math.min(math.max(count, 1), value))
end

-- Points PoB's Calcs tab at a skill. Whatever is not asked for follows the main skill's own setup
-- (skill part, stages, minion), so Calcs opens on the numbers of the side bar.
local function chooseCalcs(req)
	local tab = build.calcsTab
	local groups = build.skillsTab.socketGroupList or { }
	local group = clampIndex(req.group, #groups, build.mainSocketGroup)
	local socketGroup = groups[group]
	local list = socketGroup and socketGroup.displaySkillList or { }
	local skill = clampIndex(req.skill, #list, socketGroup and socketGroup.mainActiveSkill)
	local mode = CALC_MODES[req.mode] and req.mode or "EFFECTIVE"
	local effect = list[skill] and list[skill].activeEffect
	local instance = effect and effect.srcInstance
	local statSet, part
	if instance then
		local sets = effect.grantedEffect.statSets or { }
		statSet = clampIndex(req.statSet, #sets, instance.statSet and instance.statSet[effect.grantedEffect.id])
		local parts = effect.grantedEffect.parts
		part = parts and #parts > 1 and clampIndex(req.part, #parts, instance.skillPart) or nil
	end
	local key = table.concat({ group, skill, mode, statSet or 0, part or 0 }, "|")
	if key ~= calcsKey then
		tab.input.skill_number = group
		tab.input.misc_buffMode = mode
		if socketGroup then socketGroup.mainActiveSkillCalcs = skill end
		if instance then
			for _, field in ipairs({ "skillStageCount", "skillMineCount", "skillMinion", "skillMinionItemSet", "skillMinionSkill", "skillMinionSkillStatSetIndexLookup" }) do
				instance[field .. "Calcs"] = instance[field]
			end
			instance.skillPartCalcs = part
			instance.statSetCalcs = instance.statSet and copyTable(instance.statSet) or { }
			instance.statSetCalcs[effect.grantedEffect.id] = statSet
		end
		build.buildFlag = true
		runCallback("OnFrame")
		calcsKey = key
	end
	local env = tab.calcsEnv
	tab.input.showMinion = (req.minion and env.minion and env.player.mainSkill.minion and true) or false
	return { group = group, skill = skill, mode = mode, statSet = statSet, part = part, minion = tab.input.showMinion }
end

local function calcsActor()
	local tab = build.calcsTab
	return tab.input.showMinion and tab.calcsEnv.minion or tab.calcsEnv.player
end

-- What the skill pickers offer.
local function calcsChoices(chosen)
	local groups, skillNames, statSets, parts = { }, { }, { }, { }
	for i, group in ipairs(build.skillsTab.socketGroupList or { }) do
		groups[i] = strip(group.displayLabel or group.label or "") or ""
		if groups[i] == "" then groups[i] = "Socket group " .. i end
	end
	local socketGroup = build.skillsTab.socketGroupList[chosen.group]
	local list = socketGroup and socketGroup.displaySkillListCalcs or { }
	for i, skill in ipairs(list) do
		local from = skill.activeEffect.srcInstance and skill.activeEffect.srcInstance.explodeSource
		skillNames[i] = strip(from and ("From " .. (from.name or from.dn or "?")) or build.calcsTab.calcs.getActiveSkillDisplayName(skill))
	end
	local effect = list[chosen.skill] and list[chosen.skill].activeEffect
	if effect then
		for i, set in ipairs(effect.grantedEffect.statSets or { }) do statSets[i] = strip(set.label) or tostring(i) end
		for i, p in ipairs(effect.grantedEffect.parts or { }) do parts[i] = strip(p.name) or tostring(i) end
	end
	local env = build.calcsTab.calcsEnv
	return {
		groups = groups, skills = skillNames, statSets = statSets, parts = parts,
		hasMinion = (env.minion and env.player.mainSkill.minion and true) or false,
	}
end

-- One breakdown table: its columns, and the rows as PoB prints them.
local function breakdownTable(section)
	local cols, rows = { }, { }
	for _, col in ipairs(section.colList) do
		for _, row in ipairs(section.rowList) do
			if row[col.key] then
				cols[#cols + 1] = col
				break
			end
		end
	end
	for i, row in ipairs(section.rowList) do
		local cells = { }
		for c, col in ipairs(cols) do
			local value = row[col.key]
			-- PoB leaves a cell blank for false as well as for nothing.
			if not value then
				cells[c] = ""
			else
				value = tostring(value)
				cells[c] = value:find("%a") and value or (formatNumSep(value))
			end
		end
		local total
		if row.sourceTooltip then
			local lines = { }
			row.sourceTooltip({ AddLine = function(_, _, text) lines[#lines + 1] = strip(text) end })
			if #lines > 1 then total = table.concat(lines, "\n") end
		end
		rows[i] = { cells = cells, total = total }
	end
	local heads = { }
	for c, col in ipairs(cols) do heads[c] = { label = col.label, key = col.key, right = col.right or nil } end
	return { kind = "table", label = strip(section.label), footer = strip(section.footer), cols = heads, rows = rows }
end

-- Where one number comes from: the lines and tables PoB shows when you point at it.
local function calcSource(cell)
	local control = build.calcsTab.controls.breakdown
	control:SetBreakdownData()
	control:SetBreakdownData(cell)
	local blocks = { }
	for _, block in ipairs(control.shown and control.sectionList or { }) do
		if block.type == "TEXT" then
			local lines = { }
			for i, line in ipairs(block.lines) do lines[i] = (formatNumSep(line)) end
			blocks[#blocks + 1] = { kind = "text", lines = lines }
		elseif block.type == "TABLE" then
			blocks[#blocks + 1] = breakdownTable(block)
		end
	end
	control:SetBreakdownData()
	return #blocks > 0 and blocks or nil
end

local CALC_AREAS = { "offence", "resources", "defence" }
local function calcSections()
	local tab, actor = build.calcsTab, calcsActor()
	local sections = { }
	for _, section in ipairs(tab.sectionList) do
		if tab:CheckFlag(section) then
			local parts = { }
			for _, part in ipairs(section.subSection) do
				local rows, numbers = { }, false
				for _, rowData in ipairs(part.data) do
					if tab:CheckFlag(rowData) then
						local cells, filled = { }, false
						-- The row of column names over a wide table.
						local heads = not rowData.label
						for c, cell in ipairs(rowData) do
							local text = ""
							if cell.format and tab:CheckFlag(cell) then text = formatCalcStr(cell.format, actor, cell) end
							if text ~= "" then filled = true end
							cells[c] = { text = text, source = text ~= "" and #cell > 0 and calcSource(cell) or nil }
						end
						-- A row of pickers has nothing to read; a row PoB leaves blank is left out too.
						if filled then
							numbers = numbers or not heads
							rows[#rows + 1] = { label = strip(rowData.label), color = cssColor(rowData.color), cells = cells }
						end
					end
				end
				if numbers then
					parts[#parts + 1] = {
						id = part.id, label = section.id == "SkillSelect" and "Buffs and debuffs" or strip(part.label),
						extra = part.data.extra and formatCalcStr(part.data.extra, actor) or nil,
						folded = part.defaultCollapsed or nil, rows = rows,
					}
				end
			end
			if #parts > 0 then
				sections[#sections + 1] = {
					id = section.id, wide = section.widthCols > 1 or nil, color = cssColor(section.colour),
					-- PoB keeps Damage Taken by the damage tables for its width; it is a defence.
					area = section.id == "DamageTaken" and "defence" or CALC_AREAS[section.group] or "offence",
					parts = parts,
				}
			end
		end
	end
	return sections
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
	calcsKey = nil
	resetTrial()
	return summary()
end

-- Wears an item for a look: every number and later request counts it until it is taken off again.
function handlers.wear(req)
	if not loaded then error("no build loaded", 0) end
	if type(req.item) ~= "string" or req.item == "" then error("no item given", 0) end
	tryOn(req.slot, req.item)
	return dressed()
end

-- Puts the player's own item back in one slot, or in all of them when no slot is named.
function handlers.unwear(req)
	if not loaded then error("no build loaded", 0) end
	if real then
		if req.slot then trial[req.slot] = nil else trial = { } end
		dress(next(trial) and "trial" or "real", true)
	end
	return dressed()
end

function handlers.summary()
	if not loaded then error("no build loaded", 0) end
	dress("trial")
	return summary()
end

-- Crafting data: every visible base with its tags, and every prefix and suffix that ordinary
-- currency can roll (weights as GGG ships them: 0 or 1 per tag, first matching tag wins).
function handlers.craftdata()
	local bases = { }
	for id, base in pairs(data.itemBases) do
		if not base.hidden and base.tags then
			local tags = { }
			for tag, on in pairs(base.tags) do
				if on then tags[#tags + 1] = tag end
			end
			table.sort(tags)
			bases[#bases + 1] = {
				id = id, name = base.name, type = base.type, subType = base.subType,
				tags = tags, level = base.req and base.req.level or 1,
				implicits = base.implicitLines or { },
			}
		end
	end
	-- Mods by the pool they come from: "normal" (currency), "desecrated" (Abyss bones),
	-- "bloodmark" (Bloodvials), "corrupted" (Vaal Orb enchantments), "essence" (only from essences)
	-- and "alloy" (only from Alloys).
	local mods = { }
	local seen = { }
	local function add(id, mod, pool, needWeight, typeOverride)
		if seen[id] or not (mod.type or typeOverride) then return end
		local rolls = not needWeight
		if needWeight and mod.weightVal then
			for _, w in ipairs(mod.weightVal) do
				if w > 0 then rolls = true break end
			end
		end
		if not rolls then return end
		seen[id] = true
		local lines = { }
		-- One shield mod comes with its second range unfilled; the numbers are poe2db's.
		for i = 1, #mod do lines[i] = mod[i]:gsub("{0:%+%%}", "+(8-15)") end
		-- One Bloodmark names its item class as Americans do; the bases never do.
		local keys = { }
		for i, key in ipairs(mod.weightKey or { }) do keys[i] = key == "scepter" and "sceptre" or key end
		mods[#mods + 1] = {
			id = id, type = mod.type or typeOverride, affix = mod.affix or "", lines = lines, level = mod.level or 1,
			group = mod.group or id, statOrder = mod.statOrder or { },
			weightKey = keys, weightVal = mod.weightVal or { }, tags = mod.modTags or { },
			pool = pool,
		}
	end
	for id, mod in pairs(data.itemMods.Item) do
		if mod.type == "Prefix" or mod.type == "Suffix" then add(id, mod, "normal", true) end
	end
	-- Alloys (Expedition): the game gives these mods no spawn weight, since nothing rolls them.
	for id, mod in pairs(data.itemMods.Item) do
		if id:match("^Alloy") then add(id, mod, "alloy", false) end
		-- The Vampire essences are not in Path of Building's essence list; POEasy names them itself.
		if id:match("^EssenceVampire") then add(id, mod, "essence", false) end
	end
	for id, mod in pairs(data.itemMods.Desecrated) do
		if mod.type == "Prefix" or mod.type == "Suffix" then add(id, mod, "desecrated", true) end
	end
	for id, mod in pairs(data.itemMods.Bloodmarked) do
		if mod.type == "Prefix" or mod.type == "Suffix" then add(id, mod, "bloodmark", true) end
	end
	for id, mod in pairs(data.itemMods.Corruption) do
		add(id, mod, "corrupted", true)
	end
	local essences = { }
	for id, ess in pairs(data.essences) do
		local byClass = { }
		for class, modId in pairs(ess.mods or { }) do
			local mod = data.itemMods.Item[modId] or data.itemMods.Exclusive[modId]
			if mod then
				-- Essences with a choice of stats ("Strength, Dexterity or Intelligence") use a display
				-- mod without a type: attributes are suffixes, local defences prefixes.
				local guess = modId:find("Attributes") and "Suffix" or "Prefix"
				add(modId, mod, "essence", false, guess)
				byClass[class] = modId
			end
		end
		essences[#essences + 1] = { id = id, name = ess.name, type = ess.type, tier = ess.tierLevel or 1, mods = byClass }
	end
	return { pobVersion = launch.versionNumber, bases = bases, mods = mods, essences = essences }
end

-- What goes in sockets (runes, soul cores, idols, ...), with what each does by kind of item.
function handlers.augments()
	local list = { }
	for name, slots in pairs(data.itemMods.Runes) do
		local bySlot = { }
		for slot, mod in pairs(slots) do
			local lines = { }
			for i, line in ipairs(mod) do lines[i] = line end
			bySlot[slot] = {
				lines = lines, limit = mod.limit, level = mod.levelReq or 1, localMod = mod.localMod or false,
				corrupted = mod.canSocketInCorruptedSanctified or false,
			}
		end
		list[#list + 1] = { name = name, slots = bySlot }
	end
	table.sort(list, function(a, b) return a.name < b.name end)
	return { augments = list }
end

function handlers.tree()
	if not loaded then error("no build loaded", 0) end
	dress("trial")
	return passiveTree()
end

-- Every bigger passive's picture in the current tree, for saving the pictures up front.
function handlers.treeicons()
	local tree = main:LoadTree(latestTreeVersion)
	local seen, icons = { }, { }
	for _, node in pairs(tree and tree.nodes or { }) do
		local icon = treeIcon(node)
		if icon and not seen[icon] then
			seen[icon] = true
			icons[#icons + 1] = icon
		end
	end
	table.sort(icons)
	return { treeVersion = latestTreeVersion, icons = icons }
end

function handlers.details()
	if not loaded then error("no build loaded", 0) end
	dress("trial")
	return details()
end

function handlers.calcs(req)
	if not loaded then error("no build loaded", 0) end
	dress("trial")
	local chosen = chooseCalcs(req)
	return { chosen = chosen, choices = calcsChoices(chosen), sections = calcSections() }
end

function handlers.remove(req)
	if not loaded then error("no build loaded", 0) end
	dress("trial")
	return removeFromSlot(req.slot)
end

function handlers.compare(req)
	if not loaded then error("no build loaded", 0) end
	if type(req.item) ~= "string" or req.item == "" then error("no item given", 0) end
	-- Price checks ask about the gear the character really wears.
	dress(req.gear == "real" and "real" or "trial")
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
