# a whole line
    # indented
set a 1 ;# after a semicolon
set a 1 ; # after a semicolon and a space
set a 1 # an argument
proc f {} { # after a brace and a space
    # in a body
}
set colour {#ff0000}
set b a#b
set c \#escaped
set d "a # b"
# continued \
  puts "still the comment" \
  # and still
# an even number of backslashes ends it \\
puts done
foo a \
    # an argument on a continued line
foo b
set e [ # none, by choice
]
