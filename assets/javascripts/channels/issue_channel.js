
(function() {
  var base_url = "";
  let outdated = false;
  let savedAllAttributes = {}

  const adjustMessage = ($message) => {
    //$message.find('.journal-actions, .journal-link').remove();
    $message.find('.journal-actions').remove();
    $message.find("h4").contents().unwrap();

    // Allow at most XXX chars
    const LIMIT = 256
    var wikiChild = $message.find('.wiki');
    var wikiText = wikiChild.text();
    if(wikiText.length > LIMIT) {
      var croppedText = wikiText.substr(0, LIMIT);
      wikiChild.text(croppedText + " ...");
    }
  }

  const fromLoggedInUser = ($message) => {
    const author = $message.find('.user.active').attr('href')

    const logged_in = $('#loggedas').find('.user').attr('href')
    console.log("author_href:", author, "logged_in_href:", logged_in)
    return author == logged_in
  }

  const showMessage = (message) => {
    var $messageContainer = $('#message-container');
    var $message = $(`<div class='message'>${message}<span class='message-dismiss'><b>&times;</b></span></div>`)
    adjustMessage($message)

    if(fromLoggedInUser($message)) {
      console.log(`Message from self. Ignoring.`)
      return
    }

    console.log("message", $message.html())

    $message.appendTo($messageContainer);
    //$messageContainer.appendTo('body');
    //$messageContainer.append('body');
    $message.hide().slideDown(800, () => {
      console.log("animate grow complete")
    })

    var removeMessage = ($message) => {
      $message.slideUp(800, function() {
        console.log("removing message")
        $message.remove();
      });
    }

    var timeout = setTimeout(function() {
      removeMessage($message)
    }, 30000);

    $message.find('.message-dismiss').click(function() {
      clearTimeout(timeout);
      removeMessage($message)
    });
  }

  const backUpAllAttributes = () => {
    $("#all_attributes")
      .find("select, input, textarea")
      .filter((_, e) => $(e).attr("id") !== undefined && $(e).attr("id") !== "")
      .each((_, e) => {
        savedAllAttributes[$(e).attr("id")] = $(e).val();
      });
  };

  const toDisplayText = (elem, value) => {
    if ($(elem).prop("nodeName") !== "SELECT") return String(value);

    // A single select returns a string, a multiple select returns an array
    const texts = [].concat(value ?? [])
      .filter((v) => v !== "")
      .map((v) => $(elem).find(`option[value="${v}"]`).text());

    if (texts.length === 0) return "<empty>";
    if (texts.length === 1) return texts[0];
    return `[${texts.join(";")}]`;
  }

  const updateAttribute = (elem, newAllAttributes) => {
    const id = $(elem).attr("id");
    const $newAttribute = $(newAllAttributes).find("#" + id);
    const newValue = $newAttribute.val();
    const currentValue = $(elem).val();

    let conflict = false;
    let allowOverwrite = true;
    let updated = false;
    let hasSelectValueConflict = false;

    if (!(id in savedAllAttributes)) {
      conflict = true;
    } else if (newValue === undefined) {
      // Current form has no attributes
      conflict = true;
    } else {
      const savedValue = savedAllAttributes[id];
      const isBaseValueEqual = String(savedValue) === String(newValue);
      const isCurrentValueEqual = String(currentValue) === String(newValue);
      const isValueModified = String(savedValue) !== String(currentValue);

      if (isBaseValueEqual) {
        // Update select options
        if (
          $(elem).prop("nodeName") === "SELECT" &&
          $newAttribute.prop("nodeName") === "SELECT"
        ) {
          const currentValues = Array.isArray(currentValue)
            ? currentValue
            : currentValue
            ? [currentValue]
            : [];
          if (
            currentValues.length === 0 ||
            currentValues.every(
              (v) => $newAttribute.find(`option[value='${v}']`).length > 0,
            )
          ) {
            // Update select node options
            $(elem).empty().append($newAttribute.children().clone());
            // Restore current value
            $(elem).val(currentValue);
          } else {
            hasSelectValueConflict = true;
          }
        }

        if (!hasSelectValueConflict) {
          savedAllAttributes[id] = newValue;
          return { conflict: false, updated: false };
        }
      }

      if (!isCurrentValueEqual && (isValueModified || hasSelectValueConflict)) {
        const label = $(`label[for="${id}"]`).text().replace(/\s\*$/, "") || id;
        const currentValueDisplayText = toDisplayText(elem, currentValue);
        const newValueDisplayText = toDisplayText($newAttribute, newValue);
        const i18n = window.REDMINE_RT?.i18n || {};
        const confirmation =
          i18n.overwriteConfirmation ||
          "Another change was detected. Are you sure you want to overwrite it with the following?";
        const format = i18n.overwriteChange || "{label}: {old} → {new}";
        const changeText = format
          .split("{label}")
          .join(label)
          .split("{old}")
          .join(currentValueDisplayText)
          .split("{new}")
          .join(newValueDisplayText);

        const warning =
          "⚠️" +
          (i18n.overwriteWarning ||
            "If you do not overwrite, conflicts may occur when updating the issue.");

        allowOverwrite = confirm(
          confirmation + "\n\n" + changeText + "\n\n" + warning,
        );
      }

      if (allowOverwrite) {
        // Update select options
        if (
          $(elem).prop("nodeName") === "SELECT" &&
          $newAttribute.prop("nodeName") === "SELECT"
        ) {
          // Update select node options
          $(elem).empty().append($newAttribute.children().clone());
        }

        // update value
        if (!isCurrentValueEqual) {
          $(elem).val(newValue);
          updated = true;
        }
        savedAllAttributes[id] = newValue;
      } else {
        conflict = true;
      }
    }

    return {
      conflict: conflict,
      updated: updated
    };
  };

  const callChangeHandlerAndWait = (id) => {
    const elem = document.getElementById(id);
    if (!elem) return Promise.resolve();

    const onchange = elem.onchange;
    if (!onchange) return Promise.resolve();

    const updateIssueFromOrg = window.updateIssueFrom;
    if (typeof updateIssueFromOrg !== "function") return Promise.resolve();

    let request = null;

    window.updateIssueFrom = function (...args) {
      request = updateIssueFromOrg.apply(this, args);
      return request;
    };

    try {
      onchange.call(elem);
    } finally {
      window.updateIssueFrom = updateIssueFromOrg;
    }

    if (!request) return Promise.resolve();

    return Promise.resolve(request).then(
      () => undefined,
      () => undefined,
    );
  };

  const updateAllAttributes = async (newAllAttributes) => {
    // Update elements with onchange="updateIssueFrom" first

    const changeObservedElements = $("#all_attributes")
      .find("select, input, textarea")
      .filter(
        (_, e) =>
          e.id && e.getAttribute("onchange")?.includes("updateIssueFrom"),
      );
    for (const elem of changeObservedElements) {
      if (elem) {
        const result = updateAttribute(elem, newAllAttributes);
        if (result.conflict) return false;

        // Call change handler if the attribute was updated
        if (result.updated) await callChangeHandlerAndWait(elem.id);
      }
    }

    // Update remaining elements in #all_attributes
    const remainingElements = $("#all_attributes")
      .find("select, input, textarea")
      .filter(
        (_, e) =>
          e.id && !e.getAttribute("onchange")?.includes("updateIssueFrom"),
      );
    for (const elem of remainingElements) {
      const result = updateAttribute(elem, newAllAttributes);
      if (result.conflict) return false;
    }

    return true;
  };

  $(window).on('load', function() {
      if(window.location.pathname.indexOf("/issues/") >= 0) {
        base_url = window.location.href.split("/issues/")[0];
      }
      
      backUpAllAttributes();
      $("#issue-form").on("submit", backUpAllAttributes);
      
      $('#quick_notes_ta').each(function () {
        this.setAttribute('style', 'height:' + (this.scrollHeight) + 'px;overflow-y:hidden;');
      }).on('input', function () {
        this.style.height = 'auto';
        this.style.height = (this.scrollHeight) + 'px';
      });
      
      if( $("#history").attr("data-comment_sorting") == "asc") {
        // move div quick_notes to bottom of div history
        $("#quick_notes").insertAfter( $("#history") );
      }

      App.show_modal = function(id) {
        $( id ).dialog({
          modal: true,
          buttons: {
            Ok: function() {
              $( this ).dialog( "close" );
            }
          }
        });
      }
      
      console.log("SETTING ON CLICK");
      $('#quick_notes_btn').click(function(e) {
        console.log("clicked");
        e.stopPropagation();
        e.preventDefault();
        if (e.handled == true) {
          return;
        }
        e.handled = true;
        var $ta = $('#quick_notes_ta');
        if($ta.val().trim() == '') {
          return;
        }
        var data = {
          issue: {
            notes: $ta.val(),
            private_notes: $("#quick_notes_private_cbox").is(":checked") ? true : false
          }
        };
      
        console.log("sending PUT");

        var issue_id = window.location.pathname.split("/issues/")[1].split("?")[0];
        $.ajax({
          url: base_url + "/issues/" + issue_id + "/add_quick_notes",
          method: 'PUT',
          dataType: "text", // Expected type of server response body
          contentType: 'application/json; charset=utf-8',
          data: JSON.stringify(data),
          success: function(response) {
            console.log("PUT succcess");
            $ta.val('');
            $ta.removeData('changed');
          },
          error: function(textStatus, err) {
            console.log("PUT failed: " + textStatus);
            console.dir(err);
      
            App.show_modal("#operation_failed_message");
          }
        });
      });
  });
  
  if(window.location.pathname.indexOf("/issues/") >= 0) {
  
    var remove = function(id) {
      var item = $("#change-" + id);
      item.hide(800, function() {
        // Animation complete.
        item.remove();
      });
    };

    var item_is_visible = function (selectedTabId, item) {
      //item is an array of dom elements. We need to reach the div.journal
      var div = $(item).filter('div.journal').first();
      if(selectedTabId == "tab-notes") {
        console.log("using tab-notes")
        if($(div).hasClass("has-notes")) {
          console.log("hasClass has-notes")
          return true
        } else {
          console.log("not hasClass has-notes")
          return false
        }
      } else if(selectedTabId == "tab-properties") {
        console.log("using tab-properties")
        if($(div).hasClass("has-details")) {
          console.log("hasClass has-details")
          return true
        } else {
          console.log("not hasClass has-details")
          return false
        }
      } else {
        return true
      }
    }
  
    var add_or_update_note = function(id, indice) {

      var $history = $("#history");
  
      var sorting = $history.attr('data-comment_sorting');
  
      var existing_item = indice != null ? true : false;
  
      var url = base_url + "/journals/" + id

      let tryCount = 0;
      const maxRetryCount = 5;
      const retryInterval = 1000;

      const tryGet = function () {
        tryCount++;
        console.log(`GET ${url}`)
        $.get(url, function( data, statusText, jqXHR ) {
          console.log(`GET ${url} got statusText=${statusText}`);
    
          //console.log(`GET ${url} data:`)
          //console.log(data)
          var item = $.parseHTML(data);

          if (!outdated) {
            if(!$(item).hasClass('has-details')) {
              var lock_version = jqXHR.getResponseHeader("X-issue-lock-version");
              console.log(`new lock_version=${lock_version}`);
        
              $("#issue_lock_version").attr("value", lock_version);
            }
          }
        
          showMessage(data);

          if(existing_item) {
            console.log("existing item");
            $("#note-" + indice).parent().replaceWith(item);
          } else {
            console.log("new item");
            // new item must start as hidden and then we will show it gradually.
            $(item).css('display', 'none');
    
            if( sorting == 'desc') {
              var container = $("#tab-content-history");
              if(container) {
                  // redmine 4.2 and newer
                  container.prepend(item);
              } else {
                  // redmine 4.1 and older
                  $(item).insertBefore($history.find("h3"));
              }
            } else {
              var container = $("#tab-content-history");
              if(container) {
                  // redmine 4.2 and newer
                  container.append(item);
              } else {
                  // redmine 4.1 and older
                  $(item).insertAfter($history.find("h3"));
              }
            }

            var selectedTabId = $("#history .tabs ul li a.selected").attr("id");
            console.log("selectedTabId", selectedTabId);
            if(item_is_visible(selectedTabId, item)) {
              console.log("new item is visible");
              //show new item gradually
              $(item).show(800);
            } else {
              console.log("new item is not visible");
            }
          }
        }).fail(function(jqXHR, error, reason) {
          console.log(`${error} (try count: ${tryCount})`);
          if(reason == "Unauthorized") {
            App.show_modal("#unauthorized_message");
            return;
          } else if (reason === "Not Found") {
            if(tryCount >= maxRetryCount) {
              console.error(`Tried ${tryCount} times but failed.`); 
              return;
            }
            setTimeout(tryGet, retryInterval);
          }
        });
      }
      tryGet();
    };

    App.ws_setup(function(msg) {
      console.log("got msg");
      console.log(msg);

      if(msg.type == "issue_saved") {
        if(typeof REDMINE_ISSUE_DYNAMIC_EDIT !== 'undefined') {
          REDMINE_ISSUE_DYNAMIC_EDIT.updateIssueDetails()
        } else {
          var issue_id = window.location.pathname.split("/issues/")[1].split("?")[0];
          const url = base_url + "/issues/" + issue_id
          fetch(url, {
            method: 'GET',
            crossDomain: true,
            })
            .then(res => res.text())
            .then(async data => {
              //$("form#issue-form").replaceWith($("form#issue-form", data));
              //$("#all_attributes").replaceWith($("#all_attributes", data));
              $("div.issue.details").replaceWith($("div.issue.details", data));
              if (!outdated) {
                if(await updateAllAttributes($("#all_attributes", data))) {
                  // Update issue_lock_version
                  $("#issue_lock_version").val($("#issue_lock_version", data).val());
                } else {
                  outdated = true;
                }
              }
          })
        }
      } else if(msg.type == "journal_deleted") {
        remove(msg.journal_id);
      } else if(msg.type == "journal_saved") {
        var $item = $("#change-" + msg.journal_id);
        if($item.length == 0) {
          console.log("element " + msg.journal_id + " absent. Adding it")
          add_or_update_note(msg.journal_id); 
          //$("#last_journal_id").attr("value", msg.journal_id);
        } else {
          console.log("element already exists");
          var indice = $item.find("div[id|='note']").attr("id").split("-")[1];
          add_or_update_note(msg.journal_id, indice); 
        }
      } else if ( msg.type === "issue_relation_saved" || msg.type === "issue_relation_deleted" ) {
        setTimeout(
          () => {
            if (
              ($(`#relation-${msg.id}`).length === 0 && msg.type === "issue_relation_saved") ||
              ($(`#relation-${msg.id}`).length > 0 && msg.type === "issue_relation_deleted")
            ) {
              const issue_id = window.location.pathname.split("/issues/")[1].split("?")[0];
              const url = base_url + "/issues/" + issue_id;
              fetch(url, {
                method: "GET",
                crossDomain: true,
              })
                .then((res) => res.text())
                .then((data) => {
                  console.log("update issue relations");
                  $("#relations").html($("#relations", data).children());
                });
            }
          },
          1000 // Delay time to ignore duplicate updates by self
        );
      } else if (msg.event == "error") {
        App.show_modal("#unauthorized_message");
        App.ws_disconnect();
      }
    });
  } 
}).call(this);
  
