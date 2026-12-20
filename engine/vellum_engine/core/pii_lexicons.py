"""Offline reference lexicons for North American phone area codes and lowercase name detection."""

from __future__ import annotations

# Assigned North American Numbering Plan (NANP) 3-digit area codes (Canada + US + Toll-Free)
VALID_NANP_AREA_CODES: frozenset[str] = frozenset(
    {
        # Canada (all provinces & territories)
        "204", "226", "236", "249", "250", "263", "289", "306", "343", "354", "365", "367", "368",
        "382", "403", "416", "418", "428", "431", "437", "438", "450", "468", "474", "506", "514",
        "519", "548", "579", "581", "584", "587", "604", "613", "639", "647", "672", "683", "705",
        "709", "742", "753", "778", "780", "782", "807", "819", "825", "867", "873", "879", "902",
        "905", "942",
        # Toll-Free NANP
        "800", "833", "844", "855", "866", "877", "888",
        # United States (all active geographic area codes)
        "201", "202", "203", "205", "206", "207", "208", "209", "210", "212", "213", "214", "215",
        "216", "217", "218", "219", "220", "223", "224", "225", "228", "229", "231", "234", "239",
        "240", "248", "251", "252", "253", "254", "256", "260", "262", "267", "269", "270", "272",
        "276", "279", "281", "301", "302", "303", "304", "305", "307", "308", "309", "310", "312",
        "313", "314", "315", "316", "317", "318", "319", "320", "321", "323", "325", "326", "330",
        "331", "332", "334", "336", "337", "339", "341", "346", "347", "350", "351", "352", "360",
        "361", "364", "380", "385", "386", "401", "402", "404", "405", "406", "407", "408", "409",
        "410", "412", "413", "414", "415", "417", "419", "423", "424", "425", "430", "432", "434",
        "435", "440", "442", "443", "445", "447", "448", "458", "463", "464", "469", "470", "472",
        "475", "478", "479", "480", "484", "501", "502", "503", "504", "505", "507", "508", "509",
        "510", "512", "513", "515", "516", "517", "518", "520", "530", "531", "534", "539", "540",
        "541", "551", "557", "559", "561", "562", "563", "564", "567", "570", "571", "572", "573",
        "574", "575", "580", "582", "585", "586", "601", "602", "603", "605", "606", "607", "608",
        "609", "610", "612", "614", "615", "616", "617", "618", "619", "620", "623", "626", "628",
        "629", "630", "631", "636", "640", "641", "646", "650", "651", "656", "657", "659", "660",
        "661", "662", "667", "669", "678", "680", "681", "682", "689", "701", "702", "703", "704",
        "706", "707", "708", "712", "713", "714", "715", "716", "717", "718", "719", "720", "724",
        "725", "726", "727", "728", "731", "732", "734", "737", "740", "743", "747", "754", "757",
        "760", "762", "763", "765", "769", "770", "772", "773", "774", "775", "779", "781", "785",
        "786", "801", "802", "803", "804", "805", "806", "808", "810", "812", "813", "814", "815",
        "816", "817", "818", "820", "826", "828", "830", "831", "832", "835", "838", "839", "840",
        "843", "845", "847", "848", "850", "854", "856", "857", "858", "859", "860", "862", "863",
        "864", "865", "870", "872", "878", "901", "903", "904", "906", "907", "908", "909", "910",
        "912", "913", "914", "915", "916", "917", "918", "919", "920", "925", "928", "929", "930",
        "931", "934", "936", "937", "938", "940", "941", "943", "945", "947", "948", "949", "951",
        "952", "954", "956", "959", "970", "971", "972", "973", "978", "979", "980", "984", "985",
        "986", "989",
    }
)

# Diverse common given names (used ONLY to recover all-lowercase names like "john doe" without false positives)
COMMON_GIVEN_NAMES: frozenset[str] = frozenset(
    {
        # Common Western / North American / French-Canadian
        "aaron", "abigail", "adam", "adrian", "aiden", "alan", "albert", "alex", "alexander",
        "alexandra", "alexis", "alice", "alicia", "allison", "alyssa", "amanda", "amber", "amelia",
        "amy", "andrea", "andrew", "angela", "anna", "anne", "anthony", "antoine", "arthur",
        "ashley", "audrey", "austin", "ava", "barbara", "benjamin", "benoit", "beth", "beverly",
        "blake", "bobby", "bradley", "brandon", "brenda", "brett", "brian", "brittany", "brooke",
        "bruce", "bryan", "caleb", "cameron", "camille", "carl", "carol", "caroline", "carolyn",
        "carter", "catherine", "celine", "chad", "charles", "charlotte", "cheryl", "chloe",
        "chris", "christian", "christina", "christine", "christopher", "claire", "cody", "cole",
        "colin", "connor", "courtney", "craig", "crystal", "curtis", "cynthia", "dale", "daniel",
        "danielle", "darren", "dave", "david", "dawn", "dean", "deborah", "debra", "denise",
        "dennis", "derek", "diana", "diane", "donald", "donna", "doris", "dorothy", "douglas",
        "dustin", "dylan", "earl", "edward", "edwin", "eleanor", "elena", "elias", "elijah",
        "elizabeth", "ella", "ellen", "emily", "emma", "eric", "erica", "erik", "erin", "ethan",
        "eugene", "evan", "evelyn", "floyd", "frances", "francis", "francois", "frank", "fred",
        "gabriel", "gabrielle", "garrett", "gary", "george", "gerald", "gilles", "glenn", "gloria",
        "gordon", "grant", "greg", "gregory", "hailey", "hannah", "harold", "harper", "harry",
        "heather", "helen", "henry", "holly", "howard", "hunter", "ian", "isaac", "isabel",
        "isabella", "isabelle", "ivan", "jack", "jackson", "jacob", "jacqueline", "jake", "james",
        "jamie", "jane", "janet", "janice", "jared", "jason", "jay", "jean", "jean-luc", "jeff",
        "jeffrey", "jennifer", "jenny", "jeremy", "jerry", "jesse", "jessica", "jill", "jim",
        "jimmy", "joan", "joanne", "joe", "joel", "john", "johnny", "jonathan", "jordan", "jose",
        "joseph", "joshua", "joyce", "judith", "judy", "julia", "julian", "julie", "julien",
        "justin", "karen", "karl", "kate", "katelyn", "katherine", "kathleen", "kathryn", "kathy",
        "katie", "kayla", "keith", "kelly", "kenneth", "kevin", "kimberly", "kristen", "kristin",
        "kristina", "kyle", "lance", "larry", "laura", "lauren", "lawrence", "leah", "leon",
        "leslie", "liam", "lillian", "lily", "linda", "lindsay", "lisa", "lloyd", "logan", "lori",
        "louis", "luc", "lucas", "lucia", "luke", "lynn", "madison", "manon", "marc", "marcus",
        "margaret", "maria", "marie", "marilyn", "martha", "martin", "marvin", "mary", "mason",
        "mathieu", "matt", "matthew", "max", "maxime", "megan", "melanie", "melissa", "melvin",
        "michael", "michelle", "mike", "mitchell", "molly", "monica", "morgan", "nancy", "natalie",
        "nathalie", "nathan", "neil", "nicholas", "nick", "nicolas", "nicole", "noah", "nolan",
        "norman", "oliver", "olivia", "olivier", "oscar", "owen", "paige", "pamela", "patricia",
        "patrick", "paul", "paula", "peggy", "perry", "peter", "philip", "philippe", "phillip",
        "pierre", "rachel", "ralph", "randall", "randy", "raymond", "rebecca", "renee", "rhonda",
        "richard", "rick", "riley", "rob", "robert", "robin", "rodney", "roger", "ronald", "rosa",
        "ross", "roy", "ruben", "russell", "ruth", "ryan", "samantha", "sam", "samuel", "sandra",
        "sara", "sarah", "scott", "sean", "sebastien", "seth", "shane", "shannon", "sharon",
        "shawn", "sheila", "shelby", "sherry", "shirley", "simon", "sofia", "sophia", "sophie",
        "stacy", "stanley", "stephane", "stephanie", "stephen", "steve", "steven", "stuart",
        "susan", "suzanne", "sylvie", "tammy", "tanya", "taylor", "teresa", "terry", "theresa",
        "thomas", "tiffany", "tim", "timothy", "tina", "todd", "tom", "tony", "tracy", "travis",
        "trevor", "troy", "tyler", "valerie", "vanessa", "veronica", "victor", "victoria",
        "vincent", "virginia", "wade", "walter", "wanda", "warren", "wayne", "wendy", "wesley",
        "whitney", "william", "wyatt", "zachary", "zoe",
        # Multicultural (South Asian, Middle Eastern, East Asian, Hispanic)
        "aarav", "aditya", "ahmed", "aisha", "alejandro", "ali", "amira", "amit", "ananya",
        "arjun", "carlos", "carmen", "deepak", "diego", "divya", "farah", "fatima", "fernando",
        "hassan", "hiroshi", "hussein", "ibrahim", "javier", "juan", "karim", "kavita", "kenji",
        "khalid", "leila", "luis", "mariam", "mateo", "meera", "miguel", "mohamed", "mohammad",
        "mohammed", "muhammad", "nadia", "neha", "nikhil", "omar", "pedro", "pooja", "priya",
        "rafael", "rahul", "raj", "ravi", "ricardo", "rohan", "sakura", "samir", "sanjay",
        "sneha", "tariq", "vikram", "wei", "wei-lin", "yasmin", "youssef", "yuki", "zainab",
    }
)

# Common English words that must NEVER be treated as a surname after a lowercase given name
COMMON_NON_SURNAME_WORDS: frozenset[str] = frozenset(
    {
        "a", "an", "and", "are", "as", "at", "be", "been", "being", "by", "can", "could", "did",
        "do", "does", "done", "for", "from", "had", "has", "have", "he", "her", "here", "him",
        "his", "how", "if", "in", "into", "is", "it", "its", "may", "might", "more", "must", "my",
        "no", "not", "of", "on", "one", "only", "or", "other", "our", "out", "over", "per", "said",
        "same", "shall", "she", "should", "since", "so", "some", "such", "than", "that", "the",
        "their", "them", "then", "there", "these", "they", "this", "those", "through", "to", "too",
        "under", "up", "us", "very", "was", "we", "were", "what", "when", "where", "which",
        "while", "who", "will", "with", "would", "you", "your",
        # Document / finance / academic nouns that collide with first names (e.g. "bill of", "mark up", "grace period", "grant application")
        "account", "address", "agreement", "amount", "application", "balance", "bank", "card",
        "centre", "center", "code", "college", "company", "compliance", "confirmation", "contact",
        "course", "credit", "date", "day", "days", "department", "director", "document", "due",
        "education", "email", "employee", "enrollment", "enrolment", "fax", "fee", "file",
        "financial", "form", "hours", "id", "immigration", "information", "insurance", "invoice",
        "item", "length", "letter", "license", "line", "list", "major", "manager", "medical",
        "member", "month", "months", "name", "note", "notes", "number", "office", "order", "page",
        "pages", "part", "passport", "patient", "payment", "period", "phone", "plan", "policy",
        "postal", "president", "primary", "privacy", "program", "rate", "receipt", "record",
        "ref", "reference", "remaining", "report", "road", "schedule", "school", "science",
        "section", "security", "service", "services", "signature", "signed", "sin", "ssn",
        "standard", "state", "statement", "status", "street", "student", "study", "subject",
        "subtotal", "summary", "tax", "tel", "term", "terms", "test", "text", "time", "title",
        "total", "type", "unit", "university", "visa", "week", "weeks", "work", "year", "years",
    }
)
