/* global wp */
// The "Oculus collection" block's editor (T-167b, D-493): the choices in
// the sidebar and a preview drawn by the server with the same code as the
// page (ServerSideRender). Plain script on WordPress's own packages, so the
// plugin needs no build step.
(function (blocks, element, blockEditor, components, ServerSideRender, i18n) {
  "use strict";
  var el = element.createElement;
  var __ = i18n.__;
  blocks.registerBlockType("oculus/collection", {
    edit: function (props) {
      var a = props.attributes;
      var set = function (key) {
        return function (value) {
          var change = {};
          change[key] = value;
          props.setAttributes(change);
        };
      };
      return el(
        "div",
        blockEditor.useBlockProps(),
        el(
          blockEditor.InspectorControls,
          null,
          el(
            components.PanelBody,
            { title: __("Oculus collection", "oculus-embed") },
            el(components.SelectControl, {
              label: __("What to show", "oculus-embed"),
              value: a.show,
              options: [
                { value: "search", label: __("Search the collection", "oculus-embed") },
                { value: "browse", label: __("Newest records", "oculus-embed") },
                { value: "set", label: __("One collection", "oculus-embed") },
                { value: "item", label: __("One item", "oculus-embed") },
              ],
              onChange: set("show"),
            }),
            a.show === "set"
              ? el(components.TextControl, {
                  label: __("The collection's name", "oculus-embed"),
                  value: a.collection,
                  onChange: set("collection"),
                })
              : null,
            a.show === "item"
              ? el(components.TextControl, {
                  label: __("The item's ID", "oculus-embed"),
                  help: __("The ID at the end of the item's Oculus address.", "oculus-embed"),
                  value: a.item,
                  onChange: set("item"),
                })
              : null,
            el(components.TextControl, {
              label: __("Title for screen readers", "oculus-embed"),
              value: a.title,
              onChange: set("title"),
            }),
            el(components.TextControl, {
              label: __("Height in pixels (200 to 2000)", "oculus-embed"),
              value: a.height,
              onChange: set("height"),
            }),
          ),
        ),
        el(ServerSideRender, { block: "oculus/collection", attributes: a }),
      );
    },
    save: function () {
      return null;
    },
  });
})(wp.blocks, wp.element, wp.blockEditor, wp.components, wp.serverSideRender, wp.i18n);
